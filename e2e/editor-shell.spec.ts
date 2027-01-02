import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createSite, saveSite } from "../src/crm/site-repository";
import { buildExportPackage } from "../src/export/package";
import { mockFontFetcher } from "../tests/helpers/font-fetcher";
import { siteSlugs } from "../src/renderer";
import { renderPageHtml } from "../src/renderer/html";
import { readSectionCss } from "../src/renderer/section-css";
import { siteSpecSchema } from "../src/spec";
import type { Database } from "../src/types/database.types";
import {
  E2E_AUTHOR_ID,
  E2E_ORGANISATION_ID,
  E2E_COMPANY_ID,
  readSites,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";
import { ANONYMOUS, signInOnce } from "./support/sign-in";
import { blockOtherHosts } from "./support/questionnaire";
import { chooseOption, chooseOptionAt, chooseOptionIn } from "./support/select";

/**
 * P4.1 and P4.2: the editor shell, and its edits, on a STORED site, in a real browser, against the real
 * server, the real local database and the real renderer.
 *
 * The test saves the site itself (the studio fixture, through the repository's
 * `createSite`, as version 1), signs in as the seeded administrator (P5.1) and
 * opens `/sites/<site id>/editor`. A visitor who is not signed in is sent to
 * sign-in (checked below). No AI is called: the shell writes nothing and
 * calls nothing, and the spec checks that it saved no version.
 *
 * It shares its organisation with the other specs that write sites, so
 * `playwright.config.ts` runs them one after the other.
 */

const EDITOR_SERVER = "http://localhost:3100";
const PREVIEWS_OFF = "http://localhost:3101";
const STATE = "test-results/e2e-state-editor.json";

// Every page and every `page` fixture starts signed in as the seeded administrator.
test.use({ storageState: STATE });

test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let siteId: string;

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  // No AI is called here; the organisation needs settings only because the
  // seeding is shared with the questionnaire spec. Nothing listens on port 9.
  await seedTestOrganisation(stack, {
    baseUrl: "http://127.0.0.1:9/v1",
    model: "unused",
  });
  await signInOnce(browser, EDITOR_SERVER, STATE);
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
    companyId: E2E_COMPANY_ID,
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
  await page.goto(`${EDITOR_SERVER}/sites/${siteId}/editor`);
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

  // The pages, in order, the home page selected. (The list's own buttons: the
  // panel's fold chevron is also a button inside the Pages navigation.)
  await expect(pages.getByRole("list").getByRole("button")).toHaveText([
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
  ).toEqual([
    "assets.studio-north.example",
    // The testimonial video's file host (drawn since P8.1b).
    "cdn.open-doors.example",
    "fonts.googleapis.com",
  ]);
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
  // The page has scrolled: the preview size buttons stay in view below the
  // sticky account header, never under it.
  const headerBox = await page.locator("body header").boundingBox();
  const devices = await page
    .getByRole("group", { name: "Preview size" })
    .boundingBox();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(devices!.y).toBeGreaterThanOrEqual(
    headerBox!.y + headerBox!.height - 1,
  );
  expect(await axeViolations(page), "axe on the editor, contact").toEqual([]);
});

test("a keyboard alone reaches the preview, a page and a section", async ({
  page,
}) => {
  await openEditor(page);
  const preview = page.frameLocator('iframe[title^="Preview of the"]');

  // The skip link is the editor's first stop, right after the account header
  // (its last stop is Sign out), and it moves focus to the preview.
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Sign Out" })
    .focus();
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

  // Another section by keyboard: the outline moves to it. (Until P8.1c Team
  // had no design and this step checked "not shown"; the component tests
  // and the editor screenshot of an undrawn section keep that case.)
  const team = sections.getByRole("button", { name: /^Team/ });
  await team.focus();
  await page.keyboard.press("Enter");
  await expect(team).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("status")).toHaveText(
    /^Team selected, section 3 of 4.*It is shown in the preview/,
  );
  await expect(selected).toHaveCount(1);
  await expect(selected.getByRole("heading", { level: 2 })).not.toHaveText(
    "What we do",
  );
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
  // The Contact page opens with its gallery (drawn since P8.1d).
  await expect(preview.getByRole("heading", { level: 2 }).first()).toHaveText(
    "Recent work",
  );
  // Focus is on the frame, not lost to the page, after a followed link.
  await expect(
    page.locator('iframe[title="Preview of the Contact page"]'),
  ).toBeFocused();

  // The editor's own address did not change: the link selected a page, it did not navigate.
  expect(page.url()).toBe(`${EDITOR_SERVER}/sites/${siteId}/editor`);
});

test("hidden sections are named, and the hidden one is still previewed", async ({
  page,
}) => {
  await openEditor(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  const sections = page.getByRole("region", { name: /^Sections on/ });
  await expect(sections.getByRole("listitem")).toHaveCount(3);
  // Gallery has a design since P8.1d, so this site has no undrawn section
  // left; the "Not drawn yet" label is covered by the component tests
  // (tests/editor/editor-shell.test.tsx, with a custom section).
  await expect(
    sections.getByRole("listitem").filter({ hasText: "Gallery" }),
  ).not.toContainText("Not drawn yet");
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

/**
 * P4.2: the edits, in a real browser on the stored site. The draft lives in
 * the page only: each test opens the editor afresh, so each starts from
 * version 1, and the last test checks that nothing was saved.
 */
const sectionsRegion = (page: Page) =>
  page.getByRole("region", { name: /^Sections on/ });
const previewFrame = (page: Page) =>
  page.frameLocator('iframe[title^="Preview of the"]');
const sectionNames = (page: Page) =>
  sectionsRegion(page)
    .getByRole("listitem")
    .evaluateAll((items) =>
      items.map((item) => item.querySelector("button")?.textContent ?? ""),
    );
/** The headings of the preview's sections, in the order the page shows them (a type with no design yet is not drawn). */
const previewOrder = (page: Page) =>
  previewFrame(page).locator("main > * h1, main > * h2").allTextContents();

test("reorder by keyboard: Move down changes the list and the preview, and focus stays on the button", async ({
  page,
}) => {
  await openEditor(page);
  const before = await previewOrder(page);
  expect(before.slice(0, 2)).toEqual([
    "Design that gets remembered",
    "A studio of six",
  ]);

  const down = sectionsRegion(page).getByRole("button", {
    name: /^Move down: Top banner/,
  });
  await down.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText(
    "Top banner moved to position 2 of 6.",
  );
  // The same section's button, in its new row, keeps focus: Enter again moves it on.
  await expect(down).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByRole("status")).toHaveText(
    "Top banner moved to position 3 of 6.",
  );
  await expect(down).toBeFocused();
  expect((await sectionNames(page)).slice(0, 3)).toEqual([
    expect.stringContaining("About"),
    expect.stringContaining("Features"),
    expect.stringContaining("Top banner"),
  ]);
  // The preview was redrawn in the new order (Features is drawn since P8.1a).
  await expect
    .poll(async () => (await previewOrder(page)).slice(0, 3))
    .toEqual(["A studio of six", "How we work", "Design that gets remembered"]);

  // At the end of the others the button is unavailable but still focusable; the footer stays last.
  const names = await sectionNames(page);
  expect(names.at(-1)).toContain("Footer");
});

test("reorder by dragging a row onto another", async ({ page }) => {
  // Tall enough that every row is in view: Playwright works out where to press
  // before it scrolls the target into view, and a scroll in between would make
  // it press on another row.
  await page.setViewportSize({ width: 1280, height: 2400 });
  await openEditor(page);
  const rows = sectionsRegion(page).getByRole("listitem");
  await rows.nth(0).dragTo(rows.nth(2));
  await expect(page.getByRole("status")).toHaveText(
    "Top banner moved to position 3 of 6.",
  );
  expect((await sectionNames(page)).slice(0, 3)).toEqual([
    expect.stringContaining("About"),
    expect.stringContaining("Features"),
    expect.stringContaining("Top banner"),
  ]);
  // A footer cannot be dragged above the others.
  await rows.nth(5).dragTo(rows.nth(0));
  await expect(page.getByRole("status")).toHaveText(
    "Footer did not move. A footer always stays at the end of the page.",
  );
});

/**
 * What the preview shows now. An edit changes the loaded page in place, so the
 * frame's `srcdoc` is only what it was first loaded with.
 */
const shownHtml = (page: Page) =>
  previewFrame(page)
    .locator("html")
    .evaluate((node) => `<!DOCTYPE html>${node.outerHTML}`);

test("add a section after the selected one, then change its layout", async ({
  page,
}) => {
  await openEditor(page);
  const sections = sectionsRegion(page);
  await sections.getByRole("button", { name: /^Top banner/ }).click();

  await sections.getByRole("button", { name: "Add Services" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Services added at position 2 of 7 and selected.",
  );
  await expect(sections.getByRole("listitem")).toHaveCount(7);
  await expect(
    sections.getByRole("listitem").nth(1).getByRole("button").first(),
  ).toHaveAttribute("aria-current", "true");
  await expect(
    previewFrame(page).getByRole("heading", { name: "Our services" }),
  ).toBeVisible();
  await expect(
    previewFrame(page).locator("[data-editor-selected]"),
  ).toHaveCount(1);

  // The layout of the new section, by keyboard.
  const before = await shownHtml(page);
  const layout = page.getByRole("combobox", { name: "Layout of Services" });
  await expect(layout).toHaveText("Grid");
  await chooseOption(page, "Layout of Services", "List");
  await expect(page.getByRole("status")).toHaveText(
    "Services layout changed to List.",
  );
  await expect(layout).toBeFocused();
  await expect.poll(() => shownHtml(page)).not.toBe(before);
  await expect(
    previewFrame(page).getByRole("heading", { name: "Our services" }),
  ).toBeVisible();

  // One footer per page: the button says so and adds nothing.
  const footer = sections.getByRole("button", { name: "Add Footer" });
  await expect(footer).toHaveAttribute("aria-disabled", "true");
  // `force`: Playwright treats aria-disabled as not enabled; a real click still lands.
  await footer.click({ force: true });
  await expect(sections.getByRole("listitem")).toHaveCount(7);
});

/** P4.3: the copy form of the selected section. */
test("edit a heading: the preview follows, a missing heading is a problem, and a reload drops the draft", async ({
  page,
}) => {
  await openEditor(page);
  const sections = sectionsRegion(page);
  await sections.getByRole("button", { name: /^Top banner/ }).click();
  const form = page.getByRole("region", { name: "Edit Top banner" });
  const heading = form.getByRole("textbox", { name: "Heading (required)" });
  await expect(heading).toHaveValue("Design that gets remembered");

  // By keyboard: type, and the focus stays where it is.
  await heading.focus();
  await heading.fill("Design that works hard");
  await expect(heading).toBeFocused();
  await expect(
    previewFrame(page).getByRole("heading", {
      level: 1,
      name: "Design that works hard",
    }),
  ).toBeVisible();
  await expect(
    previewFrame(page).locator("[data-editor-selected]"),
  ).toHaveCount(1);
  await expect(
    sections.getByRole("button", { name: /^Top banner/ }),
  ).toContainText("Design that works hard");

  // A missing heading is a problem, told next to the field; the preview keeps the last good one.
  await heading.fill("");
  await expect(heading).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByText("Required", { exact: true })).toBeVisible();
  await expect(form.getByText(/^1 problem\./)).toBeVisible();
  await expect(
    previewFrame(page).getByRole("heading", {
      level: 1,
      name: "Design that works hard",
    }),
  ).toBeVisible();
  expect(await axeViolations(page), "axe with a problem showing").toEqual([]);

  // Fixed: the problem goes and the preview follows.
  await heading.fill("Back again");
  await expect(heading).not.toHaveAttribute("aria-invalid", "true");
  await expect(
    previewFrame(page).getByRole("heading", { level: 1, name: "Back again" }),
  ).toBeVisible();

  // Nothing was saved: a reload starts again from the stored site.
  await page.reload();
  await sectionsRegion(page)
    .getByRole("button", { name: /^Top banner/ })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Edit Top banner" })
      .getByRole("textbox", { name: "Heading (required)" }),
  ).toHaveValue("Design that gets remembered");
});

test("an edit is a draft, not a version: a reload starts again from the stored site", async ({
  page,
}) => {
  await openEditor(page);
  await expect(saveStatus(page)).toContainText("No unsaved changes.");
  await sectionsRegion(page).getByRole("button", { name: "Add About" }).click();
  await expect(sectionsRegion(page).getByRole("listitem")).toHaveCount(7);
  await page.reload();
  await expect(sectionsRegion(page).getByRole("listitem")).toHaveCount(6);
});

test("the edited editor and the edited site meet WCAG 2.2 AA (axe, with contrast)", async ({
  page,
}) => {
  await openEditor(page);
  const sections = sectionsRegion(page);
  await sections.getByRole("button", { name: /^Top banner/ }).click();
  await sections.getByRole("button", { name: "Add Services" }).click();
  await sections.getByRole("button", { name: "Add Contact" }).click();
  await sections.getByRole("button", { name: /^Move up: Contact/ }).click();
  await chooseOptionAt(page, page, /^Layout of/, 1);
  expect(await axeViolations(page), "axe on the edited editor").toEqual([]);

  // The edited preview (starter content included), in a page of its own.
  const frame = page.locator('iframe[title^="Preview of the"]');
  const box = await frame.boundingBox();
  const html = await shownHtml(page);
  const copy = await page.context().newPage();
  await blockOtherHosts(copy);
  await copy.setViewportSize({
    width: Math.round(box!.width),
    height: Math.round(box!.height),
  });
  await copy.setContent(html);
  await expect(copy.getByRole("main")).toBeVisible();
  expect(await axeViolations(copy), "axe on the edited preview").toEqual([]);
  await copy.close();
});

/**
 * P4.4: the media library, in a real browser, against the real local storage.
 * The upload goes through the server action (signed in) to a signed
 * address and then straight from the browser to storage.
 */
const aboutPanel = (page: Page) =>
  page.getByRole("region", { name: /^Edit About/ });

async function openAboutPicker(page: Page) {
  await sectionsRegion(page)
    .getByRole("button", { name: /^About/ })
    .click();
  const opener = aboutPanel(page).getByRole("button", {
    name: "Replace Image or Video",
  });
  await opener.click();
  await expect(
    page.getByRole("heading", { name: /^Choose media for/ }),
  ).toBeFocused();
  return opener;
}

test("pick a library image for a section by keyboard, and close with Escape", async ({
  page,
}) => {
  await openEditor(page);
  const opener = await openAboutPicker(page);
  const before = await shownHtml(page);
  // The library is a list of radios, "Use <name>" (P3.19): Space chooses one,
  // which uses it and closes the picker.
  const use = page.getByRole("radio", { name: /^Use .*work/i }).first();
  await use.focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("status")).toContainText("chosen for");
  await expect(opener).toBeFocused();
  await expect(
    page.getByRole("heading", { name: /^Choose media for/ }),
  ).toHaveCount(0);
  await expect.poll(() => shownHtml(page)).not.toBe(before);

  // Escape closes an open picker and gives focus back.
  await opener.click();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
});

test("upload an image: alt text is required, the file is stored, and the preview uses it with smaller copies", async ({
  page,
}) => {
  await openEditor(page);
  await openAboutPicker(page);

  // A real 1200 x 800 PNG, drawn in the browser.
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 800;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#336699";
    context.fillRect(0, 0, 1200, 800);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const file = page.getByLabel(/^File/).first();
  await file.setInputFiles({
    name: "Test Shop Front.png",
    mimeType: "image/png",
    buffer: Buffer.from(base64, "base64"),
  });

  // Choosing the file is the whole step: uploaded and used at once, its
  // name ("Test Shop Front") as the alt text.
  await expect(page.getByRole("status")).toContainText("chosen for", {
    timeout: 20_000,
  });

  const image = previewFrame(page).locator('img[alt="Test Shop Front"]');
  await expect(image).toHaveCount(1);
  const src = await image.getAttribute("src");
  expect(src).toContain(
    `/storage/v1/object/public/media/org/${E2E_ORGANISATION_ID}/`,
  );
  const srcset = await image.getAttribute("srcset");
  expect(srcset).toMatch(/ 480w, .* 960w, .* 1200w$/);

  // The original and a copy are really served.
  const original = await page.request.get(src!);
  expect(original.status()).toBe(200);
  expect(original.headers()["content-type"]).toContain("image/png");
  const copyUrl = srcset!.split(",")[0].trim().split(" ")[0];
  const copy = await page.request.get(copyUrl);
  expect(copy.status()).toBe(200);
  expect(copy.headers()["content-type"]).toContain("image/webp");

  // The section's panel now shows the new item.
  await expect(aboutPanel(page)).toContainText("Current: Test Shop Front");
  expect(await axeViolations(page), "axe on the editor with media").toEqual([]);
});

test("upload a logo in the Logo panel: the header shows it, and the tab icon becomes a square copy fetched across origins", async ({
  page,
}) => {
  // P3.20d: the logo's one-step upload in the real editor. The square tab icon
  // is made in the browser from the logo's address on the storage host (a
  // different origin from the app), so this also checks that storage answers
  // that fetch (CORS); the hosted project is checked separately.
  await openEditor(page);
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 300;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#aa3355";
    context.fillRect(0, 0, 600, 300);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const logo = page.getByRole("region", { name: "Logo" });
  const chooser = page.waitForEvent("filechooser");
  await logo.getByRole("button", { name: /^Upload (New )?Logo$/ }).click();
  await (
    await chooser
  ).setFiles({
    name: "Studio Mark.png",
    mimeType: "image/png",
    buffer: Buffer.from(base64, "base64"),
  });

  await expect(page.getByRole("status")).toContainText(
    "The tab icon now matches the logo",
    { timeout: 20_000 },
  );
  const header = previewFrame(page).locator("img.site-header__logo");
  await expect(header).toHaveAttribute(
    "src",
    new RegExp(`/storage/v1/object/public/media/org/${E2E_ORGANISATION_ID}/`),
  );
  const icon = previewFrame(page).locator('link[rel="icon"]');
  const iconUrl = await icon.getAttribute("href");
  expect(iconUrl).not.toBe(await header.getAttribute("src"));
  const served = await page.request.get(iconUrl!);
  expect(served.status()).toBe(200);
  expect(await axeViolations(page), "axe on the editor with a logo").toEqual(
    [],
  );
});

test("add a YouTube link: only the video id is kept", async ({ page }) => {
  await openEditor(page);
  await sectionsRegion(page)
    .getByRole("button", { name: /^Top banner/ })
    .click();
  await page
    .getByRole("region", { name: /^Edit Top banner/ })
    .getByRole("button", { name: "Replace Image or Video" })
    .click();
  await page
    .getByRole("textbox", { name: /^Video address/ })
    .fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ&utm_source=x");
  await page
    .getByRole("textbox", { name: /^Video title/ })
    .last()
    .fill("Studio reel");
  await page.getByRole("button", { name: "Add and Use" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Studio reel chosen for",
  );
  const iframe = previewFrame(page).locator("iframe[title='Studio reel']");
  await expect(iframe).toHaveAttribute(
    "src",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
  );
});

/**
 * P4.5: the design panel. A colour and a font change the preview at once, a
 * colour that is too faint shows its warning and the suggested shade fixes
 * it, and nothing is saved.
 */
test("design: change a colour and a font, see a contrast warning, take the suggestion, and a reload drops it", async ({
  page,
}) => {
  await openEditor(page);
  const design = page.getByRole("region", { name: "Design" });
  const cssVar = (name: string) =>
    previewFrame(page)
      .locator("html")
      .evaluate(
        (el, variable) =>
          getComputedStyle(el).getPropertyValue(variable).trim(),
        name,
      );

  // A colour, typed: the preview's token follows, focus stays in the field.
  const primary = design.getByRole("textbox", {
    name: "Primary colour",
    exact: true,
  });
  await primary.focus();
  await primary.fill("#0b6e4f");
  await expect(primary).toBeFocused();
  await expect.poll(() => cssVar("--color-primary")).toBe("#0b6e4f");
  await expect(page.getByText(/^Template: custom/)).toBeVisible();

  // A font, chosen from the list.
  await chooseOptionIn(page, design, "Heading font", "Lora");
  await expect.poll(() => cssVar("--font-heading")).toContain("Lora");

  // A half-typed colour is a problem tied to the field; the preview keeps the last good colour.
  await primary.fill("#0b6");
  await expect(primary).toHaveAttribute("aria-invalid", "true");
  await expect(design.getByText(/^Enter a 6-digit hex colour/)).toBeVisible();
  await expect.poll(() => cssVar("--color-primary")).toBe("#0b6e4f");

  // Too faint: the warning is beside the colour, with a suggested shade.
  await primary.fill("#ffeb99");
  await expect(design.getByText(/^Primary colour #ffeb99 has/)).toBeVisible();
  // From 1280px the Design panel is in its own scrolling column, and typing in
  // it scrolls the page so the Save Version button sits half under the sticky
  // account header, which axe reads as a small target (as in the restore test).
  // Back to the top of the page before the scan; all rules still run.
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await axeViolations(page), "axe with a warning showing").toEqual([]);
  await design
    .getByRole("button", { name: /^Set Primary Colour to #[0-9a-f]{6}$/ })
    .click();
  await expect(design.getByText(/^Primary colour #/)).toHaveCount(0);
  await expect(primary).not.toHaveValue("#ffeb99");
  await expect
    .poll(() => cssVar("--color-primary"))
    .toBe(await primary.inputValue());

  // Nothing was saved: a reload starts again from the stored site.
  await page.reload();
  await expect(
    page
      .getByRole("region", { name: "Design" })
      .getByRole("textbox", { name: "Primary colour", exact: true }),
  ).toHaveValue("#0b5fff");
});

test("device previews: the frame is as wide as the device, its media queries answer, and the draft is untouched", async ({
  page,
}) => {
  // A 13-inch laptop: the Desktop pane beside both side columns reaches the
  // 768px (md) layout. At 1280px it reaches 640px (sm); see the laptop tests.
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  const frame = page.locator('iframe[title^="Preview of the"]');
  const group = page.getByRole("group", { name: "Preview size" });
  const srcdoc = await frame.getAttribute("srcdoc");
  const inside = () =>
    previewFrame(page)
      .locator("html")
      .evaluate((el) => {
        const win = el.ownerDocument.defaultView!;
        return {
          width: win.innerWidth,
          md: win.matchMedia("(min-width: 768px)").matches,
          sm: win.matchMedia("(min-width: 640px)").matches,
        };
      });

  // Desktop (the start): as wide as the pane (the frame's own width, inside its border).
  await expect(group.getByRole("button", { name: /^Desktop/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const pane = await frame.evaluate((el) => el.clientWidth);
  expect((await inside()).width).toBe(pane);
  expect((await inside()).md).toBe(true);

  // Phone: 390px wide for real, below the first breakpoint.
  const phone = group.getByRole("button", { name: /^Phone/ });
  await phone.focus();
  await page.keyboard.press("Enter");
  await expect(phone).toBeFocused();
  await expect(phone).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status")).toHaveText(
    "Preview size: Phone, 390 pixels wide.",
  );
  await expect.poll(inside).toEqual({ width: 390, md: false, sm: false });
  expect(await axeViolations(page), "axe with the phone size").toEqual([]);

  // Tablet: exactly 768px, so the md breakpoint applies.
  const tablet = group.getByRole("button", { name: /^Tablet/ });
  await tablet.focus();
  await page.keyboard.press("Space");
  await expect.poll(inside).toEqual({ width: 768, md: true, sm: true });

  // Back to the pane's width. No device ever changed the document or saved.
  await group.getByRole("button", { name: /^Desktop/ }).click();
  await expect.poll(async () => (await inside()).width).toBe(pane);
  expect(await frame.getAttribute("srcdoc")).toBe(srcdoc);
  await expect(saveStatus(page)).toContainText("No unsaved changes.");
});

test("edits and kept drafts alone wrote no version: the site still has version 1 only", async () => {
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
    "/sites/00000000-0000-4000-8000-0000000000ff/editor",
    "/sites/not-a-uuid/editor",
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

test("a visitor who is not signed in is sent to sign-in and sees no site", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: EDITOR_SERVER,
    storageState: ANONYMOUS,
  });
  const page = await context.newPage();
  await blockOtherHosts(page);
  for (const path of [`/sites/${siteId}/editor`, `/sites/${siteId}/answers`]) {
    await page.goto(path);
    const url = new URL(page.url());
    expect(url.pathname, path).toBe("/sign-in");
    expect(url.searchParams.get("next"), path).toBe(path);
    await expect(page.locator("iframe"), path).toHaveCount(0);
    await expect(page.getByText("Studio North"), path).toHaveCount(0);
  }
  await context.close();
});

test("the fixed-data editor needs only the previews, and is a 404 without them", async ({
  browser,
}) => {
  const on = await browser.newContext({ baseURL: EDITOR_SERVER });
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

// ---------------------------------------------------------------------------
// P4.7: undo and redo, a draft kept on the device, and "Save Version".
// These come last: they write versions 2 and 3 to the site.
// ---------------------------------------------------------------------------

/** The one live status line ("Unsaved changes.", "Version 2 saved."). */
const saveStatus = (page: Page) => page.locator('span[aria-live="polite"]');
const saveGroup = (page: Page) =>
  page.getByRole("group", { name: "Save and undo" });

test("undo, redo, a draft kept across a reload, and a saved version with its summary", async ({
  page,
}) => {
  await openEditor(page);
  const items = sectionsRegion(page).getByRole("listitem");
  await expect(saveStatus(page)).toHaveText(
    "No unsaved changes. This is version 1.",
  );

  // An edit, undone and redone by button and by keyboard; the device is not touched.
  await page.getByRole("button", { name: /^Phone/ }).click();
  await sectionsRegion(page).getByRole("button", { name: "Add About" }).click();
  await expect(items).toHaveCount(7);
  await expect(saveStatus(page)).toHaveText("Unsaved changes.");
  const undo = page.getByRole("button", {
    name: "Undo Last Change",
  });
  const redo = page.getByRole("button", { name: "Redo Change" });
  await undo.focus();
  await page.keyboard.press("Enter");
  await expect(items).toHaveCount(6);
  await expect(undo).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(
    "Undone. Nothing more to undo.",
  );
  await expect(page.getByRole("button", { name: /^Phone/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await redo.focus();
  await page.keyboard.press("Space");
  await expect(items).toHaveCount(7);
  await page.keyboard.press("Control+z");
  await expect(items).toHaveCount(6);
  await page.keyboard.press("Control+Shift+z");
  await expect(items).toHaveCount(7);

  // Native undo inside a field stays native: the editor's history does not move.
  await sectionsRegion(page)
    .getByRole("button", { name: /^About/ })
    .last()
    .click();
  const heading = page.getByRole("textbox", { name: "Heading (required)" });
  await heading.fill("A new about heading");
  await heading.press("Control+z");
  await expect(items).toHaveCount(7);

  // The draft is kept on this device after a pause, and a reload offers it back.
  await expect(page.getByText("Draft kept on this device.")).toBeVisible();
  await page.reload();
  const found = page.getByRole("group", { name: "Unsaved draft found" });
  await expect(found).toBeVisible();
  await expect(items).toHaveCount(6);
  expect(await axeViolations(page), "axe with the draft prompt").toEqual([]);
  await found.getByRole("button", { name: "Restore Draft" }).click();
  await expect(items).toHaveCount(7);
  await expect(page.getByRole("status")).toHaveText(
    "Draft restored. You can undo it.",
  );
  await expect(
    page.getByRole("button", { name: "Undo Last Change" }),
  ).toBeFocused();
  // A draft is not a version.
  expect((await readSites(stack))[0].versions.map((v) => v.version)).toEqual([
    1,
  ]);

  // "Save Version" asks what changed first.
  const save = saveGroup(page).getByRole("button", { name: "Save Version" });
  await save.click();
  await expect(
    page.getByText("Say what changed, in a few words."),
  ).toBeVisible();
  const summary = page.getByRole("textbox", { name: /^What changed/ });
  await expect(summary).toBeFocused();
  expect(await axeViolations(page), "axe with the problem").toEqual([]);
  await summary.fill("Added an About section and a heading");
  await save.focus();
  await page.keyboard.press("Enter");
  await expect(saveStatus(page)).toHaveText("Version 2 saved.");
  await expect(
    page.getByRole("button", { name: "Undo Last Change" }),
  ).toBeFocused();

  // The database has the new version, with its summary and the signed-in person as author.
  const [site] = await readSites(stack);
  expect(site.versions.map((v) => v.version)).toEqual([1, 2]);
  expect(site.versions[1].changeSummary).toBe(
    "Added an About section and a heading",
  );
  expect(site.versions[1].authorId).toBe(E2E_AUTHOR_ID);
  expect(site.versions[0].changeSummary).toBe(
    "Saved by the editor shell's end-to-end test",
  );
  expect(await axeViolations(page), "axe after saving").toEqual([]);

  // A reload shows the saved version, with no draft left behind.
  await page.reload();
  await expect(items).toHaveCount(7);
  await expect(saveStatus(page)).toHaveText(
    "No unsaved changes. This is version 2.",
  );
  await expect(
    page.getByRole("group", { name: "Unsaved draft found" }),
  ).toHaveCount(0);
});

test("a stale editor cannot overwrite a newer version: it is refused in words and keeps its changes", async ({
  page,
}) => {
  await openEditor(page);
  const items = sectionsRegion(page).getByRole("listitem");
  await expect(saveStatus(page)).toHaveText(
    "No unsaved changes. This is version 2.",
  );

  // Someone else saves version 3 while this editor is open.
  const db = createClient<Database>(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const [site] = await readSites(stack);
  const newer = structuredClone(site.versions[1].spec) as {
    meta: { name: string };
  };
  newer.meta.name = "Studio North (someone else's edit)";
  await saveSite(db, {
    organisationId: E2E_ORGANISATION_ID,
    siteId,
    baseVersion: 2,
    spec: newer,
    authorId: E2E_AUTHOR_ID,
    changeSummary: "Saved by someone else",
  });

  await sectionsRegion(page)
    .getByRole("button", { name: "Add Services" })
    .click();
  await expect(items).toHaveCount(8);
  await page
    .getByRole("textbox", { name: /^What changed/ })
    .fill("My change, from the old version");
  await saveGroup(page).getByRole("button", { name: "Save Version" }).click();
  await expect(saveStatus(page)).toContainText(
    "Not saved: someone saved version 3 first.",
  );
  await expect(items).toHaveCount(8);
  expect(await axeViolations(page), "axe with the refusal").toEqual([]);

  const [after] = await readSites(stack);
  expect(after.versions.map((v) => v.version)).toEqual([1, 2, 3]);
  expect(after.versions[2].changeSummary).toBe("Saved by someone else");
});

test("version history: list, see what a version changed, restore it as a new version, and keep unsaved work", async ({
  page,
}) => {
  await openEditor(page);
  const items = sectionsRegion(page).getByRole("listitem");
  await expect(saveStatus(page)).toHaveText(
    "No unsaved changes. This is version 3.",
  );
  const before = (await readSites(stack))[0].versions;
  expect(before.map((v) => v.version)).toEqual([1, 2, 3]);

  // Nothing is read until the team asks; then the list is newest first.
  const history = page.getByRole("region", { name: /^Version history/ });
  await history.getByRole("button", { name: "Show Version History" }).click();
  const list = history.getByRole("list", { name: "Versions, newest first" });
  const rows = list.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Version 3");
  await expect(rows.first()).toContainText("(current)");
  await expect(rows.first()).toContainText("Saved by someone else");
  await expect(rows.nth(1)).toContainText(
    "Added an About section and a heading",
  );
  await expect(
    history.getByRole("button", { name: "Restore version 3" }),
  ).toHaveCount(0);

  // The diff is in words, and keyboard use keeps focus on the button.
  const showTwo = history.getByRole("button", {
    name: "Show changes in version 2",
  });
  await showTwo.focus();
  await page.keyboard.press("Enter");
  const diff = history.getByRole("region", { name: "Changes in version 2" });
  await expect(diff).toContainText("Version 2 compared with version 1.");
  await expect(diff).toContainText(/Added About to /);
  await expect(showTwo).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(
    "Showing version 2: 1 change.",
  );
  await history
    .getByRole("button", { name: "Show changes in version 3" })
    .click();
  await expect(
    history.getByRole("region", { name: "Changes in version 3" }),
  ).toContainText("Changed the site details: name.");
  expect(await axeViolations(page), "axe with the history and a diff").toEqual(
    [],
  );

  // Unsaved work in the editor, then a restore of version 1: it asks first and says what happens to it.
  await sectionsRegion(page)
    .getByRole("button", { name: "Add Services" })
    .click();
  const unsaved = await items.count();
  await expect(saveStatus(page)).toHaveText("Unsaved changes.");
  await history.getByRole("button", { name: "Restore version 1" }).click();
  const confirm = history.getByRole("group", { name: "Restore version 1?" });
  await expect(confirm).toContainText("as version 4");
  await expect(confirm).toContainText("You have unsaved changes.");
  await expect(
    confirm.getByRole("heading", { name: "Restore version 1?" }),
  ).toBeFocused();
  // At 1280px the page scrolls under the sticky account header, and focusing
  // the confirmation leaves the panel's own fold chevron half under it, which
  // axe reads as a small target. Bring the whole panel into view (below the
  // header, by the page's scroll padding) before the scan; all rules still run.
  await history.evaluate((panel) => panel.scrollIntoView({ block: "start" }));
  await expect(
    confirm.getByRole("heading", { name: "Restore version 1?" }),
  ).toBeFocused();
  expect(await axeViolations(page), "axe with the confirmation").toEqual([]);
  // Cancel writes nothing and returns focus to the button.
  await confirm.getByRole("button", { name: "Cancel the Restore" }).click();
  await expect(
    history.getByRole("button", { name: "Restore version 1" }),
  ).toBeFocused();
  expect((await readSites(stack))[0].versions).toHaveLength(3);

  await history.getByRole("button", { name: "Restore version 1" }).click();
  await history.getByRole("button", { name: "Yes, restore version 1" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Version 1 restored as version 4. Your unsaved changes were kept: Undo last change brings them back.",
  );
  await expect(saveStatus(page)).toHaveText(
    "No unsaved changes. This is version 4.",
  );
  await expect(
    history.getByRole("heading", { level: 2, name: /^Version history/ }),
  ).toBeFocused();
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText("Version 4");
  await expect(rows.first()).toContainText("Restored version 1");

  // The database has a new version 4 that copies version 1; 1 to 3 are untouched.
  const [site] = await readSites(stack);
  expect(site.versions.map((v) => v.version)).toEqual([1, 2, 3, 4]);
  expect(site.versions[3].changeSummary).toBe("Restored version 1");
  expect(site.versions[3].authorId).toBe(E2E_AUTHOR_ID);
  expect(site.versions.slice(0, 3)).toEqual(before);
  const strip = (spec: unknown) => {
    const copy = structuredClone(spec) as { meta: Record<string, unknown> };
    for (const key of ["version", "updatedAt", "updatedBy"]) {
      delete copy.meta[key];
    }
    return copy;
  };
  expect(strip(site.versions[3].spec)).toEqual(strip(site.versions[0].spec));

  // Undo brings the unsaved work back; Redo goes to the restored version again.
  await page.getByRole("button", { name: "Undo Last Change" }).click();
  await expect(items).toHaveCount(unsaved);
  await expect(saveStatus(page)).toHaveText("Unsaved changes.");
  await page.getByRole("button", { name: "Redo Change" }).click();
  await expect(saveStatus(page)).toHaveText(
    "No unsaved changes. This is version 4.",
  );

  // A reload opens the new current version, and the count is still four.
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "Editing Studio North" }),
  ).toBeVisible();
  await expect(saveStatus(page)).toHaveText(
    "No unsaved changes. This is version 4.",
  );
  await expect(
    page.getByRole("group", { name: "Unsaved draft found" }),
  ).toHaveCount(0);
  expect((await readSites(stack))[0].versions).toHaveLength(4);
  expect(await axeViolations(page), "axe after the restore").toEqual([]);
});

test("a restore from a stale editor is refused in words and writes nothing", async ({
  page,
}) => {
  await openEditor(page);
  await expect(saveStatus(page)).toHaveText(
    "No unsaved changes. This is version 4.",
  );
  const db = createClient<Database>(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const [site] = await readSites(stack);
  await saveSite(db, {
    organisationId: E2E_ORGANISATION_ID,
    siteId,
    baseVersion: 4,
    spec: site.versions[3].spec,
    authorId: E2E_AUTHOR_ID,
    changeSummary: "Saved by someone else, again",
  });
  const history = page.getByRole("region", { name: /^Version history/ });
  await history.getByRole("button", { name: "Show Version History" }).click();
  await history.getByRole("button", { name: "Restore version 2" }).click();
  await history.getByRole("button", { name: "Yes, restore version 2" }).click();
  await expect(history.getByRole("alert")).toContainText(
    "Not restored: someone saved version 5 first.",
  );
  await expect(saveStatus(page)).toHaveText(
    "No unsaved changes. This is version 4.",
  );
  expect((await readSites(stack))[0].versions.map((v) => v.version)).toEqual([
    1, 2, 3, 4, 5,
  ]);
});

test("navigation and search: edit a link and a page's SEO, see the preview follow, save a version, and reload", async ({
  page,
}) => {
  await openEditor(page);
  const frame = page.frameLocator('iframe[title^="Preview of the"]');
  const versionsBefore = (await readSites(stack))[0].versions.length;
  await expect(saveStatus(page)).toHaveText(
    `No unsaved changes. This is version ${versionsBefore}.`,
  );

  // Navigation: rename the first header link; the preview's header follows.
  const nav = page.getByRole("region", { name: "Navigation" });
  const label = nav.getByRole("textbox", { name: "Navbar link 1 text" });
  await label.fill("Start here");
  await expect(label).toBeFocused();
  await expect(
    frame.getByRole("link", { name: "Start here" }).first(),
  ).toBeVisible();
  // Only pages of the site (and a web address) are offered as targets.
  const target = nav.getByRole("combobox", { name: "Navbar link 1 goes to" });
  await target.click();
  await expect(page.getByRole("option")).toHaveText([
    "Home",
    "Services",
    "Contact",
    "A web address",
  ]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
  // Move it down with the keyboard: focus follows the link.
  const down = nav.getByRole("button", { name: "Move down link: Start here" });
  await down.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText(
    "Link Start here moved to position 2 of 3.",
  );
  await expect(
    nav.getByRole("button", { name: "Move down link: Start here" }),
  ).toBeFocused();

  // Search: a page override and the site template; the preview's <title> follows.
  const seo = page.getByRole("region", { name: "Search and sharing" });
  await seo
    .getByRole("textbox", { name: "Page title override" })
    .fill("Hello search");
  await seo.getByRole("textbox", { name: "Title template" }).fill("%s | E2E");
  // A <title> has no rendered text: read its textContent.
  await expect(frame.locator("head > title")).toHaveJSProperty(
    "textContent",
    "Hello search | E2E",
  );
  await expect(seo).toContainText("Search title: Hello search | E2E");
  expect(await axeViolations(page), "axe with the new panels").toEqual([]);

  // Save a version.
  await saveGroup(page).getByRole("button", { name: "Save Version" }).click();
  await page
    .getByRole("textbox", { name: /^What changed/ })
    .fill("Edited navigation and search text");
  await saveGroup(page).getByRole("button", { name: "Save Version" }).click();
  await expect(saveStatus(page)).toHaveText(
    `Version ${versionsBefore + 1} saved.`,
  );
  const [site] = await readSites(stack);
  expect(site.versions).toHaveLength(versionsBefore + 1);
  const saved = site.versions[versionsBefore].spec as {
    meta: { seo: { titleTemplate: string } };
    navigation: { header: { label: string }[] };
    pages: { seo?: { title?: string } }[];
  };
  expect(saved.meta.seo.titleTemplate).toBe("%s | E2E");
  expect(saved.pages[0].seo?.title).toBe("Hello search");
  expect(saved.navigation.header[1].label).toBe("Start here");

  // A reload shows the saved version in the fields.
  await page.reload();
  await expect(
    page
      .getByRole("region", { name: "Search and sharing" })
      .getByRole("textbox", { name: "Title template" }),
  ).toHaveValue("%s | E2E");
  await expect(
    page
      .getByRole("region", { name: "Navigation" })
      .getByRole("textbox", { name: "Navbar link 2 text" }),
  ).toHaveValue("Start here");
});

/** A second person: their own browser context, so their drafts and storage are their own. */
async function secondPerson(browser: Browser) {
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  await openEditor(page);
  return { page, close: () => context.close() };
}

/** "Window focus" in a page: what the editor listens to, without moving the real focus. */
const focusWindow = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("focus")));

const newerNotice = (page: Page) =>
  page.getByRole("group", { name: "A newer version was saved" });

async function saveHeading(page: Page, heading: string, summary: string) {
  await sectionsRegion(page)
    .getByRole("button", { name: /^Top banner/ })
    .click();
  await page
    .getByRole("region", { name: "Edit Top banner" })
    .getByRole("textbox", { name: "Heading (required)" })
    .fill(heading);
  await page.getByRole("textbox", { name: /^What changed/ }).fill(summary);
  await saveGroup(page).getByRole("button", { name: "Save Version" }).click();
}

test("two people edit one site: the second is warned, and non-overlapping changes combine into a new version", async ({
  page,
  browser,
}) => {
  await openEditor(page);
  const other = await secondPerson(browser);
  const b = other.page;
  const before = (await readSites(stack))[0].versions.length;

  // The second person has an unsaved change: a new section.
  await sectionsRegion(b).getByRole("button", { name: "Add Services" }).click();
  const countB = await sectionsRegion(b).getByRole("listitem").count();

  // The first person saves a different change.
  await saveHeading(page, "Design that works even harder", "A new heading");
  await expect(saveStatus(page)).toHaveText(`Version ${before + 1} saved.`);

  // The second person is told when their window is focused again.
  await focusWindow(b);
  const notice = newerNotice(b);
  await expect(notice).toBeVisible();
  await expect(b.getByRole("status")).toContainText(
    `Someone else saved version ${before + 1}`,
  );
  await expect(notice).toContainText("Changed Top banner on “Home”: heading.");
  await expect(notice).toContainText("can be combined");
  expect(await axeViolations(b), "axe with the warning").toEqual([]);

  // Combine: their section on top of the other person's heading. Not saved yet.
  await notice
    .getByRole("button", {
      name: `Combine my changes with version ${before + 1}`,
    })
    .click();
  await expect(notice).toBeHidden();
  await expect(sectionsRegion(b).getByRole("listitem")).toHaveCount(countB);
  await expect(
    previewFrame(b).getByRole("heading", {
      level: 1,
      name: "Design that works even harder",
    }),
  ).toBeVisible();
  await expect(saveStatus(b)).toHaveText("Unsaved changes.");
  expect((await readSites(stack))[0].versions).toHaveLength(before + 1);

  // Saved as a new version on top of the newest one.
  await b
    .getByRole("textbox", { name: /^What changed/ })
    .fill("Added Services");
  await saveGroup(b).getByRole("button", { name: "Save Version" }).click();
  await expect(saveStatus(b)).toHaveText(`Version ${before + 2} saved.`);
  const [site] = await readSites(stack);
  expect(site.versions.map((v) => v.version)).toHaveLength(before + 2);
  const merged = site.versions[before + 1].spec as {
    pages: { sections: { type: string; content: { heading?: string } }[] }[];
  };
  expect(merged.pages[0].sections[0].content.heading).toBe(
    "Design that works even harder",
  );
  expect(merged.pages[0].sections.some((s) => s.type === "services")).toBe(
    true,
  );
  await other.close();
});

test("two people edit one site: overlapping changes are blocked in words, nothing is merged, and a save is still refused", async ({
  page,
  browser,
}) => {
  await openEditor(page);
  const other = await secondPerson(browser);
  const b = other.page;
  const before = (await readSites(stack))[0].versions.length;

  await sectionsRegion(b)
    .getByRole("button", { name: /^Top banner/ })
    .click();
  const heading = b
    .getByRole("region", { name: "Edit Top banner" })
    .getByRole("textbox", { name: "Heading (required)" });
  await heading.fill("The second person's heading");

  await saveHeading(page, "The first person's heading", "Another heading");
  await expect(saveStatus(page)).toHaveText(`Version ${before + 1} saved.`);

  await focusWindow(b);
  const notice = newerNotice(b);
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("cannot be combined");
  await expect(notice).toContainText(
    "Top banner on “Home”: heading was changed by you and by someone else.",
  );
  const combine = notice.getByRole("button", {
    name: `Combine my changes with version ${before + 1}`,
  });
  await expect(combine).toHaveAttribute("aria-disabled", "true");
  expect(await axeViolations(b), "axe with the blocked merge").toEqual([]);
  // Playwright treats aria-disabled as not enabled; the button is meant to be pressable.
  await combine.click({ force: true });
  await expect(b.getByRole("status")).toHaveText(
    "Not combined: 1 clash. Nothing was changed.",
  );
  await expect(heading).toHaveValue("The second person's heading");

  // Keep editing: the message is replaced by one line in the status.
  await notice.getByRole("button", { name: "Keep Editing" }).click();
  await expect(notice).toBeHidden();
  await expect(saveStatus(b)).toContainText(
    `Version ${before + 1} was saved by someone else; you are on version ${before}.`,
  );
  await expect(
    b.getByRole("button", { name: "Undo Last Change" }),
  ).toBeFocused();

  // The database still refuses the stale save; the choices come back.
  await b.getByRole("textbox", { name: /^What changed/ }).fill("Mine");
  await saveGroup(b).getByRole("button", { name: "Save Version" }).click();
  await expect(saveStatus(b)).toContainText(
    `Not saved: someone saved version ${before + 1} first.`,
  );
  await expect(newerNotice(b)).toBeVisible();
  await expect(heading).toHaveValue("The second person's heading");
  expect((await readSites(stack))[0].versions).toHaveLength(before + 1);
  await other.close();
});

test("the fixed example can undo and redo but cannot save, and says so", async ({
  browser,
}) => {
  const context = await browser.newContext({ baseURL: EDITOR_SERVER });
  const page = await context.newPage();
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  const items = sectionsRegion(page).getByRole("listitem");
  const before = await items.count();
  await sectionsRegion(page).getByRole("button", { name: "Add About" }).click();
  await expect(items).toHaveCount(before + 1);
  await expect(saveStatus(page)).toContainText("Saving is not available here");
  await expect(
    saveGroup(page).getByRole("button", { name: "Save Version" }),
  ).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("button", { name: "Undo Last Change" }).click();
  await expect(items).toHaveCount(before);
  await expect(saveStatus(page)).toHaveText("No changes.");
  await context.close();
});

// P5.1a: the links in the editor. The account header of every signed-in
// screen is on the editor too: Account, Companies and Sign out are there, and
// the editor keeps only its own link to the answers.

const siteLinks = (page: Page) =>
  page.getByRole("navigation", { name: "This site" });
const accountHeader = (page: Page) => page.getByRole("banner");

test("the account header is on the editor, before the skip link and the editor's own link", async ({
  page,
}) => {
  await openEditor(page);
  await expect(
    accountHeader(page).getByRole("link", { name: "Companies" }),
  ).toBeVisible();
  await expect(siteLinks(page).getByRole("link")).toHaveCount(1);
  await expect(siteLinks(page).getByRole("button")).toHaveCount(0);
  await page.getByRole("link", { name: "Skip to the preview" }).focus();
  await page.keyboard.press("Tab");
  await expect(
    siteLinks(page).getByRole("link", { name: "Edit Answers" }),
  ).toBeFocused();
  expect(await axeViolations(page), "axe with the header").toEqual([]);
});

test("the account header stays at the top of the editor, and the side columns stay below it", async ({
  page,
}) => {
  // The side columns are sticky from 80rem (1280px) up.
  await page.setViewportSize({ width: 1280, height: 700 });
  await openEditor(page);
  await page.mouse.wheel(0, 3000);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(200);
  const header = accountHeader(page);
  await expect(header).toBeInViewport();
  const box = await header.boundingBox();
  expect(box?.y).toBe(0);
  const pages = await page
    .getByRole("navigation", { name: "Pages" })
    .boundingBox();
  expect(pages!.y).toBeGreaterThanOrEqual(box!.y + box!.height);
});

test("on a phone the account header stays at the top while the editor scrolls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await openEditor(page);
  await page.mouse.wheel(0, 2000);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(300);
  const header = accountHeader(page);
  await expect(header).toBeInViewport();
  expect((await header.boundingBox())?.y).toBe(0);
  await expect(header.getByRole("button", { name: "Sign Out" })).toBeVisible();
});

// 1280px: a 12-inch laptop. 1440px: a 13-inch MacBook. The Desktop preview
// must still reach the site's 640px (sm) and 768px (md) layouts.
for (const [width, pane] of [
  [1280, 640],
  [1440, 768],
] as const) {
  test(`on a ${width}px laptop the edit panels sit beside the preview, not under it`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openEditor(page);
    const preview = await page
      .locator('iframe[title^="Preview of the"]')
      .boundingBox();
    const panels = await page
      .getByRole("complementary", { name: "Edit panels" })
      .boundingBox();
    expect(panels!.x).toBeGreaterThanOrEqual(preview!.x + preview!.width);
    expect(panels!.x + panels!.width).toBeLessThanOrEqual(width);
    expect(
      await page
        .locator('iframe[title^="Preview of the"]')
        .evaluate((el) => el.clientWidth),
      "the Desktop preview's width",
    ).toBeGreaterThanOrEqual(pane);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      "no sideways scroll",
    ).toBe(true);
  });
}

test("the links reach the answers screen and the account", async ({ page }) => {
  await openEditor(page);
  await siteLinks(page).getByRole("link", { name: "Edit Answers" }).click();
  await expect(page).toHaveURL(`${EDITOR_SERVER}/sites/${siteId}/answers`);
  await expect(
    page.getByRole("heading", {
      name: "This site has no questionnaire answers",
    }),
  ).toBeVisible();
  await openEditor(page);
  await accountHeader(page).getByRole("link", { name: "Account" }).click();
  await expect(page).toHaveURL(`${EDITOR_SERVER}/account`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Your account" }),
  ).toBeVisible();
});

test("leaving with an unsaved change keeps it as a draft, and the editor offers it back", async ({
  page,
}) => {
  await openEditor(page);
  await sectionsRegion(page).getByRole("button", { name: "Add About" }).click();
  await expect(
    siteLinks(page).getByText(/kept as a draft on this device/),
  ).toBeVisible();
  // Straight away, before the autosave pause has passed.
  await siteLinks(page).getByRole("link", { name: "Edit Answers" }).click();
  await expect(page).toHaveURL(`${EDITOR_SERVER}/sites/${siteId}/answers`);
  await page.goBack();
  await expect(
    page.getByRole("group", { name: "Unsaved draft found" }),
  ).toBeVisible();
});

test("leaving through the account header also keeps the draft", async ({
  page,
}) => {
  await openEditor(page);
  await sectionsRegion(page).getByRole("button", { name: "Add About" }).click();
  // Straight away, before the autosave pause has passed.
  await accountHeader(page).getByRole("link", { name: "Companies" }).click();
  await expect(page).toHaveURL(`${EDITOR_SERVER}/companies`);
  await openEditor(page);
  await expect(
    page.getByRole("group", { name: "Unsaved draft found" }),
  ).toBeVisible();
});

test("Sign out works from the editor, and the editor is closed afterwards", async ({
  browser,
}) => {
  const file = "test-results/e2e-state-editor-signout.json";
  await signInOnce(browser, EDITOR_SERVER, file);
  const context = await browser.newContext({
    baseURL: EDITOR_SERVER,
    storageState: file,
  });
  const page = await context.newPage();
  await blockOtherHosts(page);
  await page.goto(`/sites/${siteId}/editor`);
  await accountHeader(page).getByRole("button", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto(`/sites/${siteId}/editor`);
  const url = new URL(page.url());
  expect(url.pathname).toBe("/sign-in");
  await expect(page.locator("iframe")).toHaveCount(0);
  await context.close();
});

test("the fixed example has no links to a session", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: EDITOR_SERVER,
    storageState: ANONYMOUS,
  });
  const page = await context.newPage();
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  await expect(
    page.getByRole("heading", { level: 1, name: /^Editing/ }),
  ).toBeVisible();
  await expect(siteLinks(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign Out" })).toHaveCount(0);
  await context.close();
});

// P3.16 on a stored site: click the headline in the preview, give that section
// its own look, save a version, and reload.
test("a section's own look: click its headline, change it, save a version, and it is still there after a reload", async ({
  page,
}) => {
  await openEditor(page);
  const frame = page.frameLocator('iframe[title^="Preview of the"]');
  const versionsBefore = (await readSites(stack))[0].versions.length;

  await frame.getByRole("heading", { level: 1 }).click();
  const box = page.getByRole("group", { name: /Style of this section/ });
  await expect(box).toBeVisible();
  await chooseOptionIn(page, box, "Heading size", "4xl");
  await box
    .getByRole("textbox", { name: "Text colour", exact: true })
    .fill("#b91c1c");
  await expect(frame.getByRole("heading", { level: 1 })).toHaveCSS(
    "color",
    "rgb(185, 28, 28)",
  );
  expect(await axeViolations(page), "axe with the style box").toEqual([]);

  await saveGroup(page).getByRole("button", { name: "Save Version" }).click();
  await page
    .getByRole("textbox", { name: /^What changed/ })
    .fill("Made the headline bigger and red");
  await saveGroup(page).getByRole("button", { name: "Save Version" }).click();
  await expect(saveStatus(page)).toHaveText(
    `Version ${versionsBefore + 1} saved.`,
  );

  // The version carries the style, and only on that section.
  const [site] = await readSites(stack);
  const saved = site.versions[versionsBefore].spec as {
    pages: { sections: { style?: Record<string, string> }[] }[];
  };
  const styled = saved.pages
    .flatMap((p) => p.sections)
    .filter((s) => s.style !== undefined);
  expect(styled).toHaveLength(1);
  expect(styled[0].style).toEqual({
    headingSize: "4xl",
    textColor: "#b91c1c",
  });

  // A reload shows it in the preview and in the box.
  await page.reload();
  await expect(
    page
      .frameLocator('iframe[title^="Preview of the"]')
      .getByRole("heading", { level: 1 }),
  ).toHaveCSS("color", "rgb(185, 28, 28)");
  await page
    .frameLocator('iframe[title^="Preview of the"]')
    .getByRole("heading", { level: 1 })
    .click();
  await expect(
    page
      .getByRole("group", { name: /Style of this section/ })
      .getByRole("combobox", { name: "Heading size" }),
  ).toHaveText("4xl");
});

// Typing straight on the preview: click the headline, type, and the panel's
// field and the preview both show it. No server write until a version is saved.
test("typing on the preview changes the section's text", async ({ page }) => {
  await openEditor(page);
  const frame = page.frameLocator('iframe[title^="Preview of the"]');
  const headline = frame.getByRole("heading", { level: 1 });
  await headline.click();
  await headline.press("ControlOrMeta+a");
  await page.keyboard.type("Typed on the page");
  await page.keyboard.press("Enter");
  await expect(
    frame.getByRole("heading", { level: 1, name: "Typed on the page" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: /^Heading/ }).first(),
  ).toHaveValue("Typed on the page");
});

// P3.17: select a word on the page and give only that word a colour.
test("styling one word changes only that word, and a button label can be typed on a double click", async ({
  page,
}) => {
  await openEditor(page);
  const frame = page.frameLocator('iframe[title^="Preview of the"]');
  const headline = frame.getByRole("heading", { level: 1 });
  const box = page.getByRole("group", { name: "Style of the selected text" });
  const paragraph = frame.locator("main p").first();
  const paragraphColour = await paragraph.evaluate(
    (el) => getComputedStyle(el).color,
  );
  // A real double click on the first word, as a person does it.
  const first = ((await headline.textContent()) ?? "").trim().split(/\s+/)[0]!;
  const position = await headline.evaluate((el, word) => {
    const text = el.firstChild as Text;
    const range = el.ownerDocument.createRange();
    const at = text.data.indexOf(word);
    range.setStart(text, at);
    range.setEnd(text, at + word.length);
    const r = range.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    return {
      x: r.left - e.left + r.width / 2,
      y: r.top - e.top + r.height / 2,
    };
  }, first);
  await headline.dblclick({ position });
  await expect(box).toContainText(first);
  await box
    .getByRole("textbox", { name: "Colour of the selected text", exact: true })
    .fill("#b91c1c");
  const word = frame.locator("h1 span[data-text-run]");
  await expect(word).toHaveText(first);
  await expect(word).toHaveCSS("color", "rgb(185, 28, 28)");
  // The rest of the headline and the other texts keep the section's colour.
  await expect(paragraph).toHaveCSS("color", paragraphColour);
  expect(await axeViolations(page), "axe with the text style box").toEqual([]);

  // A button label: double click, type, Enter.
  const button = frame.locator("main a").first();
  await button.dblclick();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Call us today");
  await page.keyboard.press("Enter");
  await expect(
    frame.locator("main a", { hasText: "Call us today" }),
  ).toBeVisible();
});

// ---------------------------------------------------------------------------
// P8.5b: the blog. Write a post, see its own page in the preview as it is
// typed, publish it, save a version: the saved site has the post's page.
// (There is no live address for a stored site yet, so "on the site" is what
// the real renderer writes from the saved version, as the live site and the
// export do.)
// ---------------------------------------------------------------------------

test("write a post, publish it, and the saved site has its page", async ({
  page,
}) => {
  await openEditor(page);
  const versionsBefore = (await readSites(stack))[0].versions.length;
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  const sections = sectionsRegion(page);
  await sections.getByRole("button", { name: /^Contact/ }).click();
  await sections.getByRole("button", { name: "Add Blog" }).click();

  const panel = page.getByRole("region", { name: "Blog Posts" });
  await panel.getByRole("button", { name: "New Post" }).click();
  const post = panel.getByRole("group", { name: /^Post:/ });
  await expect(post.getByLabel("Title")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Our first post");
  await post.getByLabel("Address").fill("first-post");
  await post.getByLabel(/^Text/).fill("## Hello\n\nWe write **every month**.");

  // The draft's own page is in the preview, drawn from the Markdown.
  const frame = page.frameLocator("iframe");
  await expect(
    frame.getByRole("heading", { level: 1, name: "Our first post" }),
  ).toBeVisible();
  await expect(
    frame.getByRole("heading", { level: 2, name: "Hello" }),
  ).toBeVisible();
  await expect(frame.locator("strong")).toHaveText("every month");
  expect(await axeViolations(page), "axe with a post open").toEqual([]);

  await chooseOptionIn(page, post, "Status", "Published");
  await expect(page.getByRole("status")).toHaveText(
    "Our first post is published.",
  );
  // Close Post: the page again, with the post in its list.
  await post.getByRole("button", { name: "Close Post" }).click();
  await expect(
    frame.getByRole("link", { name: "Our first post" }),
  ).toBeVisible();

  await page
    .getByRole("textbox", { name: /^What changed/ })
    .fill("Added a blog and its first post");
  await saveGroup(page).getByRole("button", { name: "Save Version" }).click();
  await expect(saveStatus(page)).toHaveText(
    `Version ${versionsBefore + 1} saved.`,
  );

  // The saved version: the post, published, and its page as the site writes it.
  const [site] = await readSites(stack);
  const saved = site.versions[versionsBefore].spec;
  const slug = "contact/first-post";
  expect(siteSlugs(siteSpecSchema.parse(saved))).toContain(slug);
  const html = renderPageHtml(saved, slug, { sectionCss: readSectionCss() });
  expect(html).toContain("<h1");
  expect(html).toContain("Our first post");
  expect(html).toContain("<strong>every month</strong>");
});

test("upload a licensed font, preview it and save it as a version", async ({
  page,
}) => {
  await openEditor(page);
  const before = (await readSites(stack))[0].versions.length;
  const panel = page.getByRole("region", { name: "Custom Font" });
  expect(
    (await panel.getByLabel("Choose WOFF2 file").boundingBox())?.height,
  ).toBeGreaterThanOrEqual(44);
  expect(
    (await panel.getByRole("checkbox").locator("..").boundingBox())?.height,
  ).toBeGreaterThanOrEqual(44);
  await panel.getByLabel("Font family").fill("Own Typeface");
  await panel.getByLabel("Licence note").fill("Licensed for web and export");
  await panel
    .getByLabel("Choose WOFF2 file")
    .setInputFiles(join(process.cwd(), "tests/fixtures/fonts/test-font.woff2"));
  await panel.getByRole("checkbox").check();
  // X.24: an upload that fails leaves the status empty and says nothing about
  // why. Read the server's answer and the panel's own error first, so a failure
  // names its cause (a 404 is a server from another build, a 401 or 403 a
  // session or origin problem, a 400 the upload's own refusal) instead of
  // timing out on an empty status.
  const answers: number[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname === "/api/font-upload")
      answers.push(response.status());
  });
  await panel.getByRole("button", { name: "Upload Font" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Font added to the draft" })
      .or(panel.getByRole("alert")),
  ).toBeAttached();
  expect(answers, "answers of POST /api/font-upload").toEqual([200]);
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText(
    "Font added to the draft",
  );
  const frame = page.frameLocator('iframe[title^="Preview of the"]');
  await expect
    .poll(() => frame.locator("head style").first().textContent())
    .toContain("Own Typeface");
  expect(
    await frame
      .locator("body")
      .evaluate(
        async () => (await document.fonts.load('16px "Own Typeface"')).length,
      ),
  ).toBeGreaterThan(0);
  await page
    .getByRole("textbox", { name: /^What changed/ })
    .fill("Added licensed font");
  await saveGroup(page).getByRole("button", { name: "Save Version" }).click();
  await expect(saveStatus(page)).toHaveText(`Version ${before + 1} saved.`);
  const saved = siteSpecSchema.parse(
    (await readSites(stack))[0].versions[before].spec,
  );
  expect(saved.design.tokens.fonts.heading).toMatchObject({
    family: "Own Typeface",
    source: "upload",
    file: { licenceNote: "Licensed for web and export" },
  });
  const pkg = await buildExportPackage(saved, {
    sectionCss: readSectionCss(),
    fontFetcher: mockFontFetcher(),
    fetcher: {
      fetch: async (source) =>
        source.startsWith("/storage/v1/object/public/media/")
          ? new Uint8Array(
              await (await fetch(new URL(source, stack.apiUrl))).arrayBuffer(),
            )
          : new Uint8Array(1),
    },
  });
  const font = pkg.fonts.find(
    (file) =>
      file.path.includes("own-typeface") && file.path.endsWith(".woff2"),
  );
  expect(font?.bytes).toEqual(
    new Uint8Array(
      readFileSync(join(process.cwd(), "tests/fixtures/fonts/test-font.woff2")),
    ),
  );
  expect(
    pkg.files.find((file) => file.path === "site.css")?.contents,
  ).toContain(`url("${font?.path}")`);
  expect(pkg.readme.contents).toContain("Licensed for web and export");
});
