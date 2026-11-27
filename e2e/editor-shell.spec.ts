import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { createSite } from "../src/crm/site-repository";
import type { Database } from "../src/types/database.types";
import {
  E2E_AUTHOR_ID,
  E2E_ORGANISATION_ID,
  readSites,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";
import { blockOtherHosts } from "./support/questionnaire";

/**
 * P4.1: the editor shell on a STORED site, in a real browser, against the real
 * server, the real local database and the real renderer.
 *
 * The test saves the site itself (the studio fixture, through the repository's
 * `createSite`, as version 1), then opens `/dev/editor/stored/<site id>` on the
 * third server (port 3102), the only one with the test actor
 * (`src/crm/generation/e2e-actor.ts`). The same address is a real 404 on the
 * other two (checked below). No AI is called: the shell writes nothing and
 * calls nothing, and the spec checks that it saved no version.
 *
 * It shares the test actor's organisation with `questionnaire-to-site.spec.ts`,
 * so `playwright.config.ts` runs the two one after the other.
 */

const EDITOR_SERVER = "http://localhost:3102";
const PREVIEWS_ON_ACTOR_OFF = "http://localhost:3100";
const PREVIEWS_OFF = "http://localhost:3101";

test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let siteId: string;

test.beforeAll(async () => {
  stack = requireLocalStack();
  // No AI is called here; the organisation needs settings only because the
  // seeding is shared with the questionnaire spec. Nothing listens on port 9.
  await seedTestOrganisation(stack, {
    baseUrl: "http://127.0.0.1:9/v1",
    model: "unused",
  });
  const db = createClient<Database>(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const spec: unknown = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
      "utf8",
    ),
  );
  const site = await createSite(db, {
    organisationId: E2E_ORGANISATION_ID,
    projectId: "00000000-0000-4000-8000-0000000e2e02",
    authorId: E2E_AUTHOR_ID,
    spec,
    changeSummary: "Saved by the editor shell's end-to-end test",
  });
  siteId = site.id;
});

test.afterAll(async () => {
  if (stack) await removeTestOrganisation(stack);
});

/** Run axe (WCAG 2.2 A and AA, with colour contrast) in the page or frame. */
async function axeViolations(target: Page) {
  await target.addScriptTag({ path: require.resolve("axe-core") });
  return target.evaluate(async () => {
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

/** The page list (a section can have the same name as a page: "Contact"). */
const pagesNav = (page: Page) =>
  page.getByRole("navigation", { name: "Pages" });

async function openEditor(page: Page) {
  const attempts = await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${EDITOR_SERVER}/dev/editor/stored/${siteId}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Editing Studio North" }),
  ).toBeVisible();
  return attempts;
}

test("the shell shows a stored site: its pages, its sections and a live preview", async ({
  page,
}) => {
  const attempts = await openEditor(page);
  const pages = page.getByRole("navigation", { name: "Pages" });
  const sections = page.getByRole("region", { name: /^Sections on/ });
  const preview = page.frameLocator('iframe[title^="Preview of the"]');

  // The pages, in order, the home page selected.
  await expect(pages.getByRole("button")).toHaveText([
    /Home.*Home page.*6 sections/,
    /Services.*\/services.*4 sections/,
    /Contact.*\/contact.*3 sections/,
  ]);
  await expect(pages.getByRole("button", { name: /^Home/ })).toHaveAttribute(
    "aria-current",
    "page",
  );

  // The sections of the home page, in order.
  await expect(
    page.getByRole("heading", { level: 2, name: "Sections on Home" }),
  ).toBeVisible();
  await expect(sections.getByRole("listitem")).toHaveCount(6);
  await expect(sections.getByRole("listitem").first()).toContainText(
    "Top banner",
  );

  // The preview is the real renderer's page: the spec's heading, language,
  // navigation, landmarks and the brand tokens.
  await expect(preview.getByRole("heading", { level: 1 })).toHaveText(
    "Design that gets remembered",
  );
  await expect(preview.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(preview.getByRole("main")).toBeVisible();
  await expect(preview.getByRole("contentinfo")).toBeVisible();
  await expect(preview.locator("html")).toHaveAttribute("lang", "en-US");
  await expect(preview.locator("body")).toHaveCSS(
    "background-color",
    "rgb(248, 250, 252)",
  );

  // The preview cannot run scripts (a sandboxed frame) and the editor's own
  // page has the frame, named.
  const frame = page.locator('iframe[title="Preview of the Home page"]');
  await expect(frame).toHaveAttribute("sandbox", "allow-same-origin");

  // Only the site's own font stylesheet and its fixture images were tried.
  expect(
    [...new Set(attempts.map((url) => new URL(url).hostname))].sort(),
  ).toEqual(["assets.studio-north.example", "fonts.googleapis.com"]);
});

test("the shell and the site in its preview meet WCAG 2.2 AA (axe, with contrast)", async ({
  page,
}) => {
  await openEditor(page);
  await expect(
    page.frameLocator('iframe[title^="Preview of the"]').getByRole("main"),
  ).toBeVisible();
  expect(await axeViolations(page), "axe on the editor").toEqual([]);

  // The preview frame cannot run scripts (the point of its sandbox: no script
  // can add axe to it, and without timers axe never finishes), so the same
  // document, taken from the frame's `srcdoc`, is checked in a page of its own
  // at the frame's size. `srcdoc` is exactly what the frame shows.
  const frame = page.locator('iframe[title^="Preview of the"]');
  const box = await frame.boundingBox();
  const srcdoc = await frame.getAttribute("srcdoc");
  expect(box && srcdoc).toBeTruthy();
  for (const slug of ["", "contact"]) {
    if (slug) {
      await pagesNav(page)
        .getByRole("button", { name: /^Contact/ })
        .click();
    }
    const html = (await frame.getAttribute("srcdoc")) ?? srcdoc!;
    const copy = await page.context().newPage();
    await blockOtherHosts(copy);
    await copy.setViewportSize({
      width: Math.round(box!.width),
      height: Math.round(box!.height),
    });
    await copy.setContent(html);
    await expect(copy.getByRole("main")).toBeVisible();
    expect(await axeViolations(copy), `axe on the preview of /${slug}`).toEqual(
      [],
    );
    await copy.close();
  }

  // And with another page and a section selected (the outline is not text).
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await page
    .getByRole("region", { name: /^Sections on/ })
    .getByRole("button", { name: /^Contact/ })
    .click();
  expect(await axeViolations(page), "axe on the editor, contact").toEqual([]);
});

test("a keyboard alone reaches the preview, a page and a section", async ({
  page,
}) => {
  await openEditor(page);
  const preview = page.frameLocator('iframe[title^="Preview of the"]');

  // The skip link is the first stop, and it moves focus to the preview.
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the preview" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 2, name: "Preview" }),
  ).toBeFocused();

  // Back to the page list: Tab through to the Services button and press Enter.
  const services = pagesNav(page).getByRole("button", { name: /^Services/ });
  await services.focus();
  await page.keyboard.press("Enter");
  await expect(services).toHaveAttribute("aria-current", "page");
  await expect(services).toBeFocused(); // focus is not taken away
  await expect(preview.getByRole("heading", { level: 2 }).first()).toHaveText(
    "What we do",
  );
  await expect(page.getByRole("status")).toHaveText(
    "Services page selected, 4 sections.",
  );

  // A section by keyboard: Space on its button outlines it in the preview.
  const sections = page.getByRole("region", { name: /^Sections on/ });
  const list = sections.getByRole("button", { name: /^Services/ });
  await list.focus();
  await page.keyboard.press("Space");
  await expect(list).toHaveAttribute("aria-current", "true");
  await expect(list).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(
    /^Services selected, section 1 of 4.*It is shown in the preview/,
  );
  const selected = preview.locator("[data-editor-selected]");
  await expect(selected).toHaveCount(1);
  await expect(
    selected.getByRole("heading", { name: "What we do" }),
  ).toBeVisible();
  await expect(selected).toBeInViewport();

  // A section with no design yet is selected too, said not to be shown, and
  // the outline leaves the one before (there is nothing to outline).
  const team = sections.getByRole("button", { name: /^Team/ });
  await team.focus();
  await page.keyboard.press("Enter");
  await expect(team).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("status")).toHaveText(
    /^Team selected, section 3 of 4.*It is not shown in the preview/,
  );
  await expect(selected).toHaveCount(0);
});

test("a link in the preview selects that page without leaving the editor", async ({
  page,
}) => {
  await openEditor(page);
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  await preview
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Contact" })
    .click();

  await expect(
    pagesNav(page).getByRole("button", { name: /^Contact/ }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.locator('iframe[title="Preview of the Contact page"]'),
  ).toBeVisible();
  // The gallery has no design yet, so the page opens with the contact form.
  await expect(preview.getByRole("heading", { level: 2 }).first()).toHaveText(
    "Say hello",
  );
  // Focus is on the frame, not lost to the page, after a followed link.
  await expect(
    page.locator('iframe[title="Preview of the Contact page"]'),
  ).toBeFocused();

  // The editor's own address did not change: the link selected a page, it did not navigate.
  expect(page.url()).toBe(`${EDITOR_SERVER}/dev/editor/stored/${siteId}`);
});

test("hidden sections and sections with no design yet are named, and the hidden one is still previewed", async ({
  page,
}) => {
  await openEditor(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  const sections = page.getByRole("region", { name: /^Sections on/ });
  await expect(sections.getByRole("listitem")).toHaveCount(3);
  await expect(
    sections.getByRole("listitem").filter({ hasText: "Gallery" }),
  ).toContainText("Not drawn yet");
  await expect(
    sections.getByRole("listitem").filter({ hasText: "Footer" }),
  ).toContainText("Hidden on the live site");
  // The live site leaves a hidden footer out; the preview shows it.
  await expect(
    page
      .frameLocator('iframe[title="Preview of the Contact page"]')
      .getByRole("contentinfo"),
  ).toBeVisible();
});

test("the shell saved nothing: the site still has version 1 only", async () => {
  const sites = await readSites(stack);
  expect(sites).toHaveLength(1);
  expect(sites[0].siteId).toBe(siteId);
  expect(sites[0].versions.map((v) => v.version)).toEqual([1]);
});

test("a site or an address that is not there shows the 404 page, never an editor", async ({
  page,
}) => {
  await blockOtherHosts(page);
  // The page streams, so the status is 200 (the P3.8 lesson); the body is the 404 page.
  for (const path of [
    "/dev/editor/stored/00000000-0000-4000-8000-0000000000ff",
    "/dev/editor/stored/not-a-uuid",
  ]) {
    await page.goto(`${EDITOR_SERVER}${path}`);
    await expect(page.getByText("could not be found"), path).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^Editing/ }),
      path,
    ).toHaveCount(0);
    await expect(page.locator("iframe"), path).toHaveCount(0);
  }
});

test("the stored editor is a real 404 wherever the test actor or the previews are off", async ({
  browser,
}) => {
  for (const base of [PREVIEWS_ON_ACTOR_OFF, PREVIEWS_OFF]) {
    const context = await browser.newContext({ baseURL: base });
    const page = await context.newPage();
    await blockOtherHosts(page);
    for (const path of [
      `/dev/editor/stored/${siteId}`,
      "/dev/editor/stored/off",
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), `${base}${path}`).toBe(404);
      await expect(page.getByText("could not be found")).toBeVisible();
      await expect(page.locator("iframe")).toHaveCount(0);
    }
    await context.close();
  }
});

test("the fixed-data editor needs only the previews, and is a 404 without them", async ({
  browser,
}) => {
  const on = await browser.newContext({ baseURL: PREVIEWS_ON_ACTOR_OFF });
  const onPage = await on.newPage();
  await blockOtherHosts(onPage);
  const ok = await onPage.goto("/dev/editor/fixture/valid-studio");
  expect(ok?.status()).toBe(200);
  await expect(
    onPage.getByRole("heading", { level: 1, name: "Editing Studio North" }),
  ).toBeVisible();
  await on.close();

  const off = await browser.newContext({ baseURL: PREVIEWS_OFF });
  const offPage = await off.newPage();
  const gone = await offPage.goto("/dev/editor/fixture/valid-studio");
  expect(gone?.status()).toBe(404);
  await off.close();
});
