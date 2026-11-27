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

/**
 * P3.9: the whole questionnaire path in a real browser, against the real
 * server action, the real local database and the real AI code:
 *
 *   fill in the questionnaire -> "Write my site" -> version 1 (the answers) and
 *   version 2 (the AI's text) saved -> the saved site rendered as a page.
 *
 * What is real and what is not:
 * - The app is the production build, on a third server (port 3102) that has
 *   the end-to-end test actor switched on (`src/crm/generation/e2e-actor.ts`:
 *   its own flag, never on Vercel, a database on this machine only). The
 *   other two servers (3100, 3101) do not have it, so the real app still
 *   answers "Sign-in is not set up yet" there (checked below and in
 *   questionnaire.spec.ts).
 * - The database is this project's local Supabase stack. The spec creates an
 *   organisation, project and author with fixed ids and removes them after.
 * - No real AI is called: the organisation's AI settings point at a fake
 *   OpenAI-compatible service on 127.0.0.1 (started here) that answers with
 *   the recorded fixture `tests/fixtures/claude/site-content-bakery.json`.
 *   The app's own provider code, retry, repair and usage log all run. The
 *   browser has every other host cut off, and ANTHROPIC_API_KEY is cleared
 *   on that server.
 *
 * One test walks the steps in order (they depend on each other); the file runs
 * in one worker (`serial`) because the steps share one organisation.
 */

const TEST_ACTOR_SERVER = "http://localhost:3102";
const PREVIEWS_ON_ACTOR_OFF = "http://localhost:3100";
const PREVIEWS_OFF = "http://localhost:3101";

test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let fakeAi: FakeAi;

test.beforeAll(async () => {
  stack = requireLocalStack();
  fakeAi = await startFakeAi("site-content-bakery");
  await seedTestOrganisation(stack, {
    baseUrl: fakeAi.baseUrl,
    model: "e2e-recorded",
  });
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
  const context = await browser.newContext({ baseURL: TEST_ACTOR_SERVER });
  const page = await context.newPage();

  // --- 1. The questionnaire, and "Write my site" -----------------------------
  const attempts = await openQuestionnaire(page);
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

  // --- 3. The saved site, rendered -------------------------------------------
  await page.goto(`/dev/stored/${siteId}`);
  await expect(page.locator("html")).toHaveAttribute("lang", "en-GB");
  await expect(page).toHaveTitle(/Fennel & Flour Bakery/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, nofollow",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Bread worth getting up early for",
  );
  await expect(
    page.getByText("Sourdough, pastries and celebration cakes, baked before"),
  ).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
  // The design from the questionnaire reached the page: the brand colour is a
  // token of the saved spec, so the page's stylesheet carries it.
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll("style")]
        .map((style) => style.textContent ?? "")
        .join(" ")
        .toLowerCase(),
    ),
  ).toContain("#b45309");

  // The other pages the person asked for are there and say what the AI wrote.
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "About" }).click();
  await expect(page).toHaveURL(new RegExp(`/dev/stored/${siteId}/about$`));
  await expect(page.getByText("A family bakery").first()).toBeVisible();
  await nav.getByRole("link", { name: "Services" }).click();
  await expect(page.getByText("Celebration cakes").first()).toBeVisible();
  await expect(page.getByText("What we bake")).toBeVisible();

  // The rendered site meets WCAG 2.2 AA (axe, with contrast), on each page.
  for (const path of ["", "/about", "/services", "/contact"]) {
    await page.goto(`/dev/stored/${siteId}${path}`);
    await expect(page.getByRole("main")).toBeVisible();
    expect(await axeViolations(page), `axe on /dev/stored/<id>${path}`).toEqual(
      [],
    );
  }

  // A site or page that is not there shows the 404 page and none of the site.
  // (The status is not asserted: the page streams, and a streaming page that
  // calls notFound() has already sent 200, the P3.8 lesson. The proxy gives a
  // real 404 only for the switched-off cases below.)
  for (const path of [
    `${siteId}/nope`,
    "00000000-0000-4000-8000-0000000000ff",
    "not-a-uuid",
  ]) {
    await page.goto(`/dev/stored/${path}`);
    await expect(page.getByText("could not be found"), path).toBeVisible();
    await expect(page.getByRole("main"), path).toHaveCount(0);
  }

  // The rendered site links the font stylesheet of its font pairing, as an
  // exported page does (it is cut off here). Nothing else leaves this machine.
  expect([...new Set(attempts.map((url) => new URL(url).hostname))]).toEqual([
    "fonts.googleapis.com",
  ]);
  await context.close();

  // --- 4. The stored site is not shown where the test actor is off ------------
  // Port 3100 has the previews on but no test actor: the page cannot read the
  // site, so it shows the 404 page and none of the site (the status is 200
  // there, as above). Port 3101 has the previews off: the proxy's real 404.
  for (const [base, status] of [
    [PREVIEWS_ON_ACTOR_OFF, 200],
    [PREVIEWS_OFF, 404],
  ] as const) {
    const other = await browser.newContext({ baseURL: base });
    const otherPage = await other.newPage();
    await blockOtherHosts(otherPage);
    const response = await otherPage.goto(`/dev/stored/${siteId}`);
    expect(response?.status(), base).toBe(status);
    await expect(otherPage.getByText("could not be found"), base).toBeVisible();
    await expect(otherPage.getByRole("main"), base).toHaveCount(0);
    await other.close();
  }
});

test.describe("the test actor is off without its flag", () => {
  test("the real app (port 3100) still refuses to write: nobody is signed in", async ({
    browser,
  }) => {
    const sitesBefore = (await readSites(stack)).length;
    const context = await browser.newContext({
      baseURL: PREVIEWS_ON_ACTOR_OFF,
    });
    const page = await context.newPage();
    const attempts = await openQuestionnaire(page);
    for (const step of STEP_FILLERS) {
      await step.fill(page);
      await next(page);
    }
    await page.getByRole("button", { name: "Finish questionnaire" }).click();
    await page.getByRole("button", { name: "Write my site" }).click();
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Sign-in is not set up yet",
    );
    // Nothing was written and the fake AI heard nothing more.
    expect((await readSites(stack)).length).toBe(sitesBefore);
    expect(fakeAi.requests).toHaveLength(1);
    expect(attempts).toEqual([]);
    await context.close();
  });
});
