import { expect, test, type Page } from "@playwright/test";
import {
  blockOtherHosts,
  next,
  openQuestionnaire,
  STEP_FILLERS,
} from "./support/questionnaire";
import {
  readSites,
  readUsage,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  startFakeAi,
  E2E_AUTHOR_ID,
  type FakeAi,
  type LocalStack,
} from "./support/e2e-stack";
import { signInOnce } from "./support/sign-in";

/**
 * P3.9 (signed in since P5.1): the whole questionnaire path in a real browser,
 * against the real server action, the real local database and the real AI code:
 *
 *   sign in -> fill in the questionnaire -> "Write my site" -> version 1 (the
 *   answers) and version 2 (the AI's text) saved -> the saved site, drawn by
 *   the editor's preview.
 *
 * What is real and what is not:
 * - The app is the production build on port 3100, and the person signs in
 *   through the real sign-in page as a seeded administrator
 *   (`./support/e2e-stack.ts`). There is no test-only way past sign-in.
 * - The database is this project's local Supabase stack. The spec creates an
 *   organisation, project and administrator with fixed ids and removes them
 *   after.
 * - No real AI is called: the organisation's AI settings point at a fake
 *   OpenAI-compatible service on 127.0.0.1 (started here) that answers with
 *   the recorded fixture `tests/fixtures/claude/site-content-bakery.json`.
 *   The app's own provider code, retry, repair and usage log all run. The
 *   browser has every other host cut off, and ANTHROPIC_API_KEY is cleared on
 *   the server (`playwright.config.ts`).
 *
 * One test walks the steps in order (they depend on each other); the file runs
 * in one worker (`serial`) because the steps share one organisation.
 */

const SERVER = "http://localhost:3100";
const STATE = "test-results/e2e-state-questionnaire.json";

test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let fakeAi: FakeAi;

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  fakeAi = await startFakeAi("site-content-bakery");
  await seedTestOrganisation(stack, {
    baseUrl: fakeAi.baseUrl,
    model: "e2e-recorded",
  });
  await signInOnce(browser, SERVER, STATE);
});

test.afterAll(async () => {
  await fakeAi?.close();
  if (stack) await removeTestOrganisation(stack);
});

/** Run axe (WCAG 2.2 A and AA, with colour contrast) on the page. */
async function axeViolations(page: Page) {
  await page.addScriptTag({ path: require.resolve("axe-core") });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import("axe-core") }).axe;
    const results = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
    });
    return results.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target.join(" ")),
    }));
  });
}

test("a person completes the questionnaire and sees the saved, versioned site rendered", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: STATE,
  });
  const page = await context.newPage();

  // --- 1. The questionnaire, and "Write my site" -----------------------------
  const attempts = await openQuestionnaire(page, "/questionnaire");
  for (const step of STEP_FILLERS) {
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      step.heading,
    );
    await step.fill(page);
    await next(page);
  }
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Review");
  await page.getByRole("button", { name: "Finish questionnaire" }).click();
  await page.getByRole("button", { name: "Write my site" }).click();

  const heading = page.getByRole("heading", { level: 2 });
  await expect(heading).toHaveText("Your site is written and saved");
  await expect(heading).toBeFocused();
  await expect(page.getByText("Saved as version 2.")).toBeVisible();
  // The sections the AI wrote can each be written again.
  await expect(
    page.getByRole("button", { name: /^Write again: top banner section/ }),
  ).toBeVisible();

  // --- 2. What was saved: version 1 is the answers, version 2 the AI's text ---
  const sites = await readSites(stack);
  expect(sites).toHaveLength(1);
  const [{ siteId, versions }] = sites;
  expect(versions.map((v) => v.version)).toEqual([1, 2]);
  const [v1, v2] = versions;
  expect(v1.authorId).toBe(E2E_AUTHOR_ID);
  expect(v2.authorId).toBe(E2E_AUTHOR_ID);

  const sectionsOf = (spec: Record<string, unknown>, slug: string) => {
    const pages = spec.pages as {
      slug: string;
      sections: { type: string; content: Record<string, unknown> }[];
    }[];
    return pages.find((p) => p.slug === slug)?.sections ?? [];
  };
  const heroOf = (spec: Record<string, unknown>) =>
    sectionsOf(spec, "").find((s) => s.type === "hero");

  // Both versions carry the answers and the design from the questionnaire.
  for (const { spec } of versions) {
    expect(spec.meta).toMatchObject({
      name: "Fennel & Flour Bakery",
      language: "en-GB",
    });
    expect(spec.source).toMatchObject({
      origin: "questionnaire",
      questionnaireAnswers: { business: { name: "Fennel & Flour Bakery" } },
    });
    expect(JSON.stringify(spec.design)).toContain("#b45309".toLowerCase());
  }
  // Version 1 has no AI text yet; version 2 has the recorded text.
  expect(JSON.stringify(v1.spec.pages)).not.toContain(
    "Bread worth getting up early for",
  );
  expect(heroOf(v1.spec)?.content.heading).not.toBe(
    "Bread worth getting up early for",
  );
  expect(heroOf(v2.spec)?.content.heading).toBe(
    "Bread worth getting up early for",
  );
  expect(v2.spec.meta).toMatchObject({
    seo: {
      description: expect.stringContaining("family bakery in Bristol"),
    },
  });
  // The history says what each version is.
  expect(v1.changeSummary).toBeTruthy();
  expect(v2.changeSummary).toBeTruthy();
  expect(v2.changeSummary).not.toBe(v1.changeSummary);

  // The AI service was asked exactly once, with the answers in the prompt, and
  // the tokens it reported are in the usage log.
  expect(fakeAi.requests).toHaveLength(1);
  expect(JSON.stringify(fakeAi.requests[0])).toContain("Fennel & Flour Bakery");
  expect(await readUsage(stack)).toEqual([
    { kind: "create", calls: 1, input_tokens: 812, output_tokens: 436 },
  ]);

  // Filling in, writing and saving reached no other host (not even the AI's).
  expect(attempts).toEqual([]);

  // --- 3. The saved site, drawn by the editor's preview ----------------------
  await page.goto(`/sites/${siteId}/editor`);
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  await expect(preview.locator("html")).toHaveAttribute("lang", "en-GB");
  await expect(preview.getByRole("heading", { level: 1 })).toHaveText(
    "Bread worth getting up early for",
  );
  await expect(
    preview.getByText(
      "Sourdough, pastries and celebration cakes, baked before",
    ),
  ).toBeVisible();
  await expect(preview.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(preview.getByRole("main")).toBeVisible();
  await expect(preview.getByRole("contentinfo")).toBeVisible();
  // The design from the questionnaire reached the page: the brand colour is a
  // token of the saved spec, so the preview's stylesheet carries it.
  expect(
    await preview.locator("html").evaluate((html) =>
      [...html.ownerDocument.querySelectorAll("style")]
        .map((style) => style.textContent ?? "")
        .join(" ")
        .toLowerCase(),
    ),
  ).toContain("#b45309");
  // The editor lists the pages the person asked for.
  const pages = page.getByRole("navigation", { name: "Pages" });
  await expect(pages.getByRole("button", { name: /^About/ })).toBeVisible();
  await expect(pages.getByRole("button", { name: /^Services/ })).toBeVisible();
  await expect(pages.getByRole("button", { name: /^Contact/ })).toBeVisible();
  expect(await axeViolations(page), "axe on the editor").toEqual([]);

  // A site that is not there (or is another organisation's) shows the 404 page
  // and none of the editor. The page streams, so the status is 200 (the P3.8
  // lesson); the body is what counts.
  for (const path of [
    `${siteId}x`,
    "00000000-0000-4000-8000-0000000000ff",
    "not-a-uuid",
  ]) {
    await page.goto(`/sites/${path}/editor`);
    await expect(page.getByText("could not be found"), path).toBeVisible();
    await expect(page.locator("iframe"), path).toHaveCount(0);
  }

  // Only the fonts of the site's own pairing are asked for, and nothing else
  // leaves this machine.
  expect([...new Set(attempts.map((url) => new URL(url).hostname))]).toEqual([
    "fonts.googleapis.com",
  ]);
  await context.close();
});

test.describe("nobody who is not signed in can reach or write anything", () => {
  test("the questionnaire and the editor send a visitor to sign-in, and nothing is written", async ({
    browser,
  }) => {
    const sitesBefore = (await readSites(stack)).length;
    const context = await browser.newContext({ baseURL: SERVER });
    const page = await context.newPage();
    const attempts = await blockOtherHosts(page);
    const [{ siteId }] = await readSites(stack);
    for (const path of [
      "/questionnaire",
      `/sites/${siteId}/editor`,
      `/sites/${siteId}/answers`,
      "/invite",
      "/account",
    ]) {
      await page.goto(path);
      const url = new URL(page.url());
      expect(url.pathname, path).toBe("/sign-in");
      expect(url.searchParams.get("next"), path).toBe(path);
      await expect(
        page.getByRole("heading", { level: 1, name: "Sign in" }),
        path,
      ).toBeVisible();
      await expect(page.locator("iframe"), path).toHaveCount(0);
    }
    expect((await readSites(stack)).length).toBe(sitesBefore);
    expect(attempts).toEqual([]);
    await context.close();
  });

  test("the form on the /dev preview cannot write either: the server says you are not signed in", async ({
    browser,
  }) => {
    const sitesBefore = (await readSites(stack)).length;
    const context = await browser.newContext({ baseURL: SERVER });
    const page = await context.newPage();
    const attempts = await openQuestionnaire(page);
    for (const step of STEP_FILLERS) {
      await step.fill(page);
      await next(page);
    }
    await page.getByRole("button", { name: "Finish questionnaire" }).click();
    await page.getByRole("button", { name: "Write my site" }).click();
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "You are not signed in",
    );
    // Nothing was written and the fake AI heard nothing more.
    expect((await readSites(stack)).length).toBe(sitesBefore);
    expect(fakeAi.requests).toHaveLength(1);
    expect(attempts).toEqual([]);
    await context.close();
  });
});
