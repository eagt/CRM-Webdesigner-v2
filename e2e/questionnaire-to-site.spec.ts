import { createClient } from "@supabase/supabase-js";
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
  E2E_ORGANISATION_ID,
  E2E_COMPANY_ID,
  type FakeAi,
  type LocalStack,
} from "./support/e2e-stack";
import { signInOnce } from "./support/sign-in";

/**
 * P3.9 (signed in since P5.1): the whole questionnaire path in a real browser,
 * against the real server action, the real local database and the real AI code:
 *
 *   sign in -> fill in the questionnaire -> "Write My Site" -> version 1 (the
 *   answers) and version 2 (the AI's text) saved -> the saved site, drawn by
 *   the editor's preview.
 *
 * What is real and what is not:
 * - The app is the production build on port 3100, and the person signs in
 *   through the real sign-in page as a seeded administrator
 *   (`./support/e2e-stack.ts`). There is no test-only way past sign-in.
 * - The database is this project's local Supabase stack. The spec creates an
 *   organisation, company and administrator with fixed ids and removes them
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

  // --- 1. The questionnaire, and "Write My Site" -----------------------------
  const attempts = await openQuestionnaire(page, "/questionnaire");
  for (const step of STEP_FILLERS) {
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      step.heading,
    );
    await step.fill(page);
    await next(page);
  }
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Review");
  await page.getByRole("button", { name: "Finish Questionnaire" }).click();
  await page.getByRole("button", { name: "Write My Site" }).click();

  const heading = page.getByRole("heading", { level: 2 });
  await expect(heading).toHaveText("Your site is written and saved");
  await expect(heading).toBeFocused();
  await expect(page.getByText("Saved as version 2.")).toBeVisible();
  // The sections the AI wrote can each be written again.
  await expect(
    page.getByRole("button", { name: /^Write Again: top banner section/ }),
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
        page.getByRole("heading", { level: 1, name: "Sign In" }),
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
    await page.getByRole("button", { name: "Finish Questionnaire" }).click();
    await page.getByRole("button", { name: "Write My Site" }).click();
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

// P3.13 and P3.14, last in the file because the tests above count the AI's
// requests and the sites.
test("a person picks Light and Dark and uploads a logo, and the saved site has both palettes, the logo and its icon", async ({
  browser,
}) => {
  // A real 1x1 PNG: the browser reads it, makes the icon from it and sends both.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: STATE,
  });
  const page = await context.newPage();
  const sitesBefore = (await readSites(stack)).length;
  await openQuestionnaire(page, "/questionnaire");
  for (const step of STEP_FILLERS.slice(0, -1)) {
    await step.fill(page);
    await next(page);
  }
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Brand Style",
  );

  // The theme question sits with the colours, just before the Background colour.
  const theme = page.getByRole("group", {
    name: /Which theme should the site have/,
  });
  await expect(theme).toBeVisible();
  await expect(theme.getByLabel(/^Light(?! and)/)).toBeChecked();
  await page.getByLabel(/^Brand colour/).fill("#b45309");
  await theme.getByLabel(/^Light and Dark/).check();
  await page.getByLabel(/^Classic/).check();

  // Upload Logo: a real file, a real signed upload to local storage.
  await page.getByLabel("Logo file").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(page.getByAltText("Your uploaded logo")).toBeVisible();
  await expect(page.getByText("Logo uploaded.")).toBeVisible();
  expect(await axeViolations(page), "axe on the brand step").toEqual([]);

  await next(page);
  await expect(page.getByText("Light and Dark")).toBeVisible();
  await page.getByRole("button", { name: "Finish Questionnaire" }).click();
  await page.getByRole("button", { name: "Write My Site" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Your site is written and saved",
  );

  const sites = await readSites(stack);
  expect(sites).toHaveLength(sitesBefore + 1);
  const { siteId, versions } = sites[sites.length - 1];
  const spec = versions[versions.length - 1].spec as {
    meta: { logo?: string; favicon?: string };
    mediaLibrary: { id: string; url: string; width: number }[];
    design: {
      tokens: {
        colors: { background: string };
        darkColors?: { background: string };
      };
    };
  };
  expect(spec.design.tokens.colors.background).not.toBe(
    spec.design.tokens.darkColors?.background,
  );
  expect(spec.design.tokens.darkColors).toBeDefined();
  expect(spec.meta.logo).toBe("logo");
  expect(spec.meta.favicon).toBe("icon");
  const logo = spec.mediaLibrary.find((m) => m.id === "logo")!;
  const icon = spec.mediaLibrary.find((m) => m.id === "icon")!;
  expect(icon.width).toBe(192);
  // Both files are really stored, and are served as pictures.
  for (const url of [logo.url, icon.url]) {
    const response = await context.request.get(url);
    expect(response.status(), url).toBe(200);
    expect(response.headers()["content-type"], url).toContain("image/");
  }

  // The editor's preview draws the logo in the header, and the switch (hidden
  // there: the preview has no script).
  await page.goto(`/sites/${siteId}/editor`);
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  await expect(preview.locator(".site-header__logo")).toHaveAttribute(
    "src",
    logo.url,
  );
  await expect(preview.locator("[data-theme-toggle]")).toHaveCount(1);
  await context.close();
});

// P3.15: the answers are saved the moment the questionnaire is finished, with
// no AI; writing the site is a second step; and the person can come back.
test("finishing the questionnaire saves the answers with no AI, and the site can be written later from the company page", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: STATE,
  });
  const page = await context.newPage();
  const sitesBefore = (await readSites(stack)).length;
  const aiCallsBefore = fakeAi.requests.length;
  await openQuestionnaire(page, "/questionnaire");
  for (const step of STEP_FILLERS) {
    await step.fill(page);
    await next(page);
  }
  await page.getByRole("button", { name: "Finish Questionnaire" }).click();

  // Saved, and only saved: no button was pressed, and the AI heard nothing.
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Your answers are saved",
  );
  await expect(
    page.getByRole("link", { name: "Open the Editor" }),
  ).toBeVisible();
  const sites = await readSites(stack);
  expect(sites).toHaveLength(sitesBefore + 1);
  const { siteId, versions } = sites[sites.length - 1];
  expect(versions.map((v) => v.version)).toEqual([1]);
  expect(versions[0].changeSummary).toBe("Created from the questionnaire");
  expect(fakeAi.requests).toHaveLength(aiCallsBefore);
  expect(expectedNoSections(versions[0].spec)).toBe(true);

  // Coming back later: the company page says so and links to what can be done.
  await page.goto(`/companies/${E2E_COMPANY_ID}?site=${siteId}`);
  const tools = page.getByRole("region", { name: "Site tools" });
  await expect(
    tools.getByRole("heading", { name: /^Site \d+ has no text yet$/ }),
  ).toBeVisible();
  await expect(
    tools.getByRole("link", { name: "Open the Editor" }),
  ).toHaveAttribute("href", `/sites/${siteId}/editor`);
  await expect(
    tools.getByRole("link", { name: "Edit Answers" }),
  ).toHaveAttribute("href", `/sites/${siteId}/answers`);
  expect(await axeViolations(page), "axe on the company page").toEqual([]);

  // Write My Site is the same panel as right after saving, on the saved site.
  await tools.getByRole("link", { name: "Write My Site" }).click();
  await expect(page).toHaveURL(new RegExp(`/sites/${siteId}/continue$`));
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Your answers are saved",
  );
  await page.getByRole("button", { name: "Write My Site" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Your site is written and saved",
  );
  const after = (await readSites(stack)).find((s) => s.siteId === siteId)!;
  expect(after.versions.map((v) => v.version)).toEqual([1, 2]);
  // No second site was made, and the AI was asked exactly once.
  expect(await readSites(stack)).toHaveLength(sitesBefore + 1);
  expect(fakeAi.requests).toHaveLength(aiCallsBefore + 1);

  // Once written, the company page says so.
  await page.goto(`/companies/${E2E_COMPANY_ID}?site=${siteId}`);
  await expect(
    page
      .getByRole("region", { name: "Site tools" })
      .getByRole("heading", { name: /^Site \d+ is written$/ }),
  ).toBeVisible();
  await context.close();
});

// X.7, last: it deletes (archives) the seeded company, which the tests above use.
test("an administrator with no company is told to create one, creates it, and the questionnaire writes a site", async ({
  browser,
}) => {
  const service = createClient(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const archived = await service
    .from("companies")
    .update({ archived_at: new Date().toISOString() })
    .eq("organisation_id", E2E_ORGANISATION_ID);
  expect(archived.error).toBeNull();

  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: STATE,
  });
  const page = await context.newPage();
  for (const path of ["/import", "/questionnaire"]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { level: 1, name: "Create a company first" }),
      path,
    ).toBeVisible();
    await expect(page.getByText("You are not signed in"), path).toHaveCount(0);
    expect(await axeViolations(page), `axe on ${path}`).toEqual([]);
  }

  await page.getByRole("link", { name: "Create a Company" }).click();
  await expect(page).toHaveURL(/\/companies$/);
  await page.getByRole("button", { name: "Create Company" }).click();
  const dialog = page.getByRole("dialog", { name: "Create company" });
  await dialog.getByLabel("Company name").fill("E2E first company");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  await openQuestionnaire(page, "/questionnaire");
  for (const step of STEP_FILLERS) {
    await step.fill(page);
    await next(page);
  }
  await page.getByRole("button", { name: "Finish Questionnaire" }).click();
  await page.getByRole("button", { name: "Write My Site" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Your site is written and saved",
  );
  await context.close();
});

/** A site with only its answers has pages and no sections. */
function expectedNoSections(spec: Record<string, unknown>): boolean {
  const pages = spec.pages as { sections: unknown[] }[];
  return pages.length > 0 && pages.every((p) => p.sections.length === 0);
}
