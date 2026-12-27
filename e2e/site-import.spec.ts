import { expect, test, type Page } from "@playwright/test";
import {
  DEFAULT_TEMPLATE,
  scrapedStyleTokens,
  siteSpecSchema,
} from "../src/spec";
import {
  readSites,
  readUsage,
  E2E_COMPANY_ID,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  startFakeAi,
  type FakeAi,
  type LocalStack,
} from "./support/e2e-stack";
import { startFakeSite, type FakeSite } from "./support/fake-site";
import { blockOtherHosts } from "./support/questionnaire";
import { signInOnce } from "./support/sign-in";

/**
 * P7.10, Phase 7's "Done when": paste a URL, confirm the colours and fonts,
 * and get an editable, versioned site with its colours, content and redirects.
 *
 * Real browser, real server, real local database and bucket. The site is the
 * synthetic bakery served on this machine (`support/fake-site.ts`): the test
 * server sends the importer's requests there (`IMPORT_TEST_SITE_SERVER`), and
 * the address guard of P7.8 still checks every address, so a private address
 * is still refused. The AI is the fake service with the recorded mapping
 * fixture: no real site and no real AI are reached. Shares the seeded
 * organisation with the other specs that write sites, so it runs last in that
 * chain (`playwright.config.ts`).
 */

const SERVER = "http://localhost:3100";
const STATE = "test-results/e2e-state-import.json";
const BRAND = "#0f766e";

test.use({ storageState: STATE });
// Reading, then writing: two server steps, each well under a minute here.
test.setTimeout(120_000);

let stack: LocalStack;
let fakeAi: FakeAi;
let site: FakeSite;

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  fakeAi = await startFakeAi("scrape-mapping-bakery");
  site = await startFakeSite();
  await seedTestOrganisation(stack, {
    baseUrl: fakeAi.baseUrl,
    model: "e2e-recorded",
  });
  await signInOnce(browser, SERVER, STATE);
});

test.afterAll(async () => {
  await fakeAi?.close();
  await site?.close();
  if (stack) await removeTestOrganisation(stack);
});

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
    return results.violations.map((v) => v.id);
  });
}

test.describe.configure({ mode: "serial" });

test("a private address is refused before any request", async ({ page }) => {
  await blockOtherHosts(page);
  await page.goto(`${SERVER}/companies`);
  await page.getByRole("link", { name: "Open E2E company" }).click();
  await page.getByRole("link", { name: "Import Site", exact: true }).click();
  await expect(page).toHaveURL(`${SERVER}/companies/${E2E_COMPANY_ID}/import`);
  expect(await axeViolations(page)).toEqual([]);

  await page.getByLabel("Site address").fill("http://127.0.0.1:3190/");
  await page.getByRole("button", { name: "Read the Site" }).click();
  await expect(
    page.getByRole("heading", {
      name: "That address points to a private network",
    }),
  ).toBeFocused();
  expect(site.requests).toEqual([]);
  expect(fakeAi.requests).toHaveLength(0);
  expect(await axeViolations(page)).toEqual([]);
});

test("paste a URL, confirm the colours, get an editable, versioned site", async ({
  page,
}) => {
  const attempts = await blockOtherHosts(page);
  await page.goto(`${SERVER}/import`);
  await page.getByLabel("Site address").fill("http://fennel.example/");
  await page.getByRole("button", { name: "Read the Site" }).click();

  // The confirm step: the site was read, nothing written yet.
  const confirm = page.getByRole("heading", {
    name: "Check the colours and fonts",
  });
  await expect(confirm).toBeFocused({ timeout: 60_000 });
  expect(site.requests).toEqual(
    expect.arrayContaining([
      "http://fennel.example/",
      "https://www.fennel.example/",
      "https://www.fennel.example/about-us",
      "https://www.fennel.example/menu",
      "https://www.fennel.example/contact",
    ]),
  );
  expect(fakeAi.requests).toHaveLength(0);
  expect(await readSites(stack)).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("radio", { name: "Another colour" }).click();
  await page.getByLabel("Colour code").fill(BRAND);
  // The fonts are the shadcn Select: its text is "Family (category)".
  const fontOf = async (label: string) =>
    ((await page.getByRole("combobox", { name: label }).textContent()) ?? "")
      .replace(/ \([a-z-]+\)$/, "")
      .trim();
  const headingFont = await fontOf("Heading font");
  const bodyFont = await fontOf("Body font");
  await page.getByRole("button", { name: "Accept and Generate" }).click();

  const done = page.getByRole("heading", { name: "The site is imported" });
  await expect(done).toBeFocused({ timeout: 90_000 });
  await expect(page.getByText(/It is saved as version 1\./)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  // One AI request (the mapping; the pictures' own alt text was usable).
  expect(fakeAi.requests).toHaveLength(1);
  expect(await readUsage(stack)).toEqual([
    expect.objectContaining({ kind: "create", calls: 1 }),
  ]);

  // Versioned: one site, version 1, with the source, colours, content and redirects.
  const sites = await readSites(stack);
  expect(sites).toHaveLength(1);
  const [stored] = sites;
  expect(stored!.versions.map((v) => v.version)).toEqual([1]);
  const spec = siteSpecSchema.parse(stored!.versions[0]!.spec);
  expect(spec.source).toEqual({
    origin: "url",
    sourceUrl: "http://fennel.example/",
  });
  expect(spec.design.tokens).toEqual(
    scrapedStyleTokens(
      { brandColor: BRAND, headingFont, bodyFont },
      DEFAULT_TEMPLATE,
    ).tokens,
  );
  expect(spec.redirects).toEqual([
    { from: "/about-us", to: "/about" },
    { from: "/menu", to: "/services" },
  ]);
  expect(spec.mediaLibrary).toHaveLength(3);

  // Editable: the editor opens on it and shows the imported text.
  await page.getByRole("link", { name: "Open the Editor" }).click();
  await expect(page).toHaveURL(`${SERVER}/sites/${stored!.siteId}/editor`);
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  await expect(preview.getByRole("heading", { level: 1 })).toHaveText(
    "Bread worth getting up for",
  );

  // Nothing but this machine and the curated fonts was asked for.
  for (const url of attempts) {
    expect(new URL(url).hostname, url).toMatch(
      /^fonts\.(googleapis|gstatic)\.com$/,
    );
  }
});

test("Import Again from the company page: the next version, the design kept (P7.11)", async ({
  page,
}) => {
  await blockOtherHosts(page);
  const [before] = await readSites(stack);
  const v1 = siteSpecSchema.parse(before!.versions[0]!.spec);
  const aiBefore = fakeAi.requests.length;

  await page.goto(`${SERVER}/companies/${E2E_COMPANY_ID}`);
  await page
    .getByRole("region", { name: "Site tools" })
    .getByRole("link", { name: "Import Again" })
    .click();
  await expect(page).toHaveURL(
    `${SERVER}/sites/${before!.siteId}/import-again`,
  );
  await expect(
    page.getByRole("heading", { name: "Read fennel.example again" }),
  ).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("button", { name: "Import Again" }).click();
  const done = page.getByRole("heading", {
    name: "The site is imported again",
  });
  await expect(done).toBeFocused({ timeout: 90_000 });
  await expect(page.getByText(/It is saved as version 2\./)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  expect(fakeAi.requests).toHaveLength(aiBefore + 1);
  const usage = await readUsage(stack);
  expect(usage).toHaveLength(2);
  expect(usage).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "create", calls: 1 }),
      expect.objectContaining({ kind: "all", calls: 1 }),
    ]),
  );

  const [after] = await readSites(stack);
  expect(after!.versions.map((v) => v.version)).toEqual([1, 2]);
  // Version 1 is as it was; version 2 keeps the design, pictures and redirects.
  expect(after!.versions[0]!.spec).toEqual(before!.versions[0]!.spec);
  const v2 = siteSpecSchema.parse(after!.versions[1]!.spec);
  expect(after!.versions[1]!.changeSummary).toBe(
    "Imported again from fennel.example",
  );
  expect(v2.design).toEqual(v1.design);
  expect(v2.mediaLibrary).toEqual(v1.mediaLibrary);
  expect(v2.redirects).toEqual(v1.redirects);
});

test("a site with pages of other kinds: every page read is a page, in the header (P8.7)", async ({
  page,
}) => {
  await blockOtherHosts(page);
  fakeAi.use("scrape-mapping-directory");
  const aiBefore = fakeAi.requests.length;
  const before = (await readSites(stack)).map((s) => s.siteId);

  await page.goto(`${SERVER}/import`);
  await page.getByLabel("Site address").fill("https://northside.example/");
  await page.getByRole("button", { name: "Read the Site" }).click();
  await expect(
    page.getByRole("heading", { name: "Check the colours and fonts" }),
  ).toBeFocused({ timeout: 60_000 });
  await page.getByRole("button", { name: "Accept and Generate" }).click();
  const done = page.getByRole("heading", { name: "The site is imported" });
  await expect(done).toBeFocused({ timeout: 90_000 });
  // The page with no text is the only one not used, and the person is told.
  await expect(
    page.getByText("Not used: https://northside.example/photos", {
      exact: false,
    }),
  ).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  expect(fakeAi.requests).toHaveLength(aiBefore + 1);

  const created = (await readSites(stack)).find(
    (s) => !before.includes(s.siteId),
  )!;
  const spec = siteSpecSchema.parse(created.versions[0]!.spec);
  expect(spec.pages.map((p) => [p.slug, p.title])).toEqual([
    ["", "Home"],
    ["about", "About"],
    ["faq", "FAQ"],
    ["plumbers", "Plumbers"],
    ["electricians", "Electricians"],
    ["areas-we-cover", "Areas We Cover"],
    ["home-2", "Welcome back"],
    ["contact", "Contact"],
  ]);
  expect(spec.redirects).toEqual([
    { from: "/Areas_We_Cover.html", to: "/areas-we-cover" },
    { from: "/home", to: "/home-2" },
    { from: "/photos", to: "/" },
  ]);

  // Editable: the editor opens on it, and its header links every page.
  await page.getByRole("link", { name: "Open the Editor" }).click();
  await expect(page).toHaveURL(`${SERVER}/sites/${created.siteId}/editor`);
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  const header = preview.getByRole("navigation").first();
  for (const [, title] of spec.pages.map((p) => [p.slug, p.title])) {
    await expect(header.getByRole("link", { name: title! })).toBeVisible();
  }
});
