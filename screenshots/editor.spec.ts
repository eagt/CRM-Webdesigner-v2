import { expect, test, type Page } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";
import { chooseOption, chooseOptionIn } from "../e2e/support/select";
import { settled } from "./preview-frame";

/**
 * P4.1: the editor shell at every width (one Playwright project each,
 * `screenshots/widths.ts`): the first page, and another page with a section
 * selected (the outline in the preview). The shell is fixed data on
 * `/dev/editor/fixture/<fixture>` (no server, no database, no AI), with the
 * studio fixture, which has hidden and not-yet-designed sections.
 *
 * Stable by construction, as the other screenshot tests: our own production
 * build, every request to another host refused (so the preview's web fonts are
 * not loaded and the system fonts show) except the fixture's images, which get
 * a local transparent pixel, reduced motion.
 */

/** The page list (a section can have the same name as a page: "Contact"). */
const pagesNav = (page: Page) =>
  page.getByRole("navigation", { name: "Pages" });

/** A 1x1 transparent PNG, served from memory. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

async function open(page: Page) {
  const attempts = await blockOtherHosts(page);
  // A refused image's broken box can change size after it is "complete", which
  // moved the preview by up to 15px at a random time. Answer the fixture's
  // images with a local pixel instead (still recorded, still never fetched).
  // Routes added later win, so other requests (fonts, the video) stay refused.
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    (route) => {
      if (route.request().resourceType() !== "image") return route.fallback();
      attempts.push(route.request().url());
      return route.fulfill({ contentType: "image/png", body: PIXEL });
    },
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dev/editor/fixture/valid-studio");
  await expect(
    page.getByRole("heading", { level: 1, name: "Editing Studio North" }),
  ).toBeVisible();
  await expect(page.frameLocator("iframe").getByRole("main")).toBeVisible();
  return attempts;
}

/**
 * X.21: the preview's size bar is `position: sticky`, and a full-page capture
 * draws it wherever the page happens to be scrolled. What the page is scrolled
 * to is left by the click that selected the section (Playwright scrolls the
 * button into view), and under load it differed: 2 of 120 runs at 390px drew
 * the bar 2,143px lower (8,150 pixels, the bar only). So before a shot the page
 * is scrolled to the top, and the mouse is parked in the corner: where it was
 * left also came from that scroll, and decides which element looks hovered.
 * At 1280px the page is only 54px taller than the window, and the scroll made
 * no difference to the picture there.
 */
const still = async (page: Page) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)))
    .toBe(0);
  await page.mouse.move(0, 0);
};

const shot = async (page: Page, name: string) => {
  await settled(page);
  await still(page);
  await expect(page).toHaveScreenshot(`editor-${name}.png`, { fullPage: true });
};

test("the first page", async ({ page }) => {
  const attempts = await open(page);
  await shot(page, "home");
  // The font stylesheet of the preview was refused and the images of the
  // fixture were answered locally; nothing else left the machine.
  expect(
    [...new Set(attempts.map((url) => new URL(url).hostname))].sort(),
  ).toEqual([
    // The testimonial video's file host (drawn since P8.1b).
    "cdn.open-doors.example",
    "fonts.googleapis.com",
  ]);
});

test("another page with a section selected", async ({ page }) => {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Services/ })
    .click();
  await page
    .getByRole("region", { name: /^Sections on/ })
    .getByRole("button", { name: /^Services/ })
    .click();
  await expect(
    page.frameLocator("iframe").locator("[data-editor-selected]"),
  ).toHaveCount(1);
  await shot(page, "services-selected");
});

test("a page with a hidden section and one with no design yet", async ({
  page,
}) => {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await expect(
    page
      .frameLocator('iframe[title="Preview of the Contact page"]')
      .getByRole("main"),
  ).toBeVisible();
  await shot(page, "contact-hidden");
});

/**
 * P4.2: the edit states. The draft is in memory, so each test makes its edit
 * on the fixture page and the picture is taken straight after.
 */
const sectionsRegion = (page: Page) =>
  page.getByRole("region", { name: /^Sections on/ });
const selected = (page: Page) =>
  page.frameLocator("iframe").locator("[data-editor-selected]");

test("a section moved up one place and still selected", async ({ page }) => {
  await open(page);
  // The contact page: no video or image in what it draws, so nothing loads
  // late and moves (the top banner's video does).
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  const sections = sectionsRegion(page);
  await sections.getByRole("button", { name: /^Contact/ }).click();
  await sections.getByRole("button", { name: /^Move up: Contact/ }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Contact moved to position 1 of 3.",
  );
  await expect(selected(page)).toHaveCount(1);
  await shot(page, "section-moved");
});

test("a section added from the library, selected, with its layout choice", async ({
  page,
}) => {
  await open(page);
  // The contact page again: nothing in it loads late.
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  const sections = sectionsRegion(page);
  await sections.getByRole("button", { name: /^Contact/ }).click();
  await sections.getByRole("button", { name: "Add Services" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Services added at position 3 of 4 and selected.",
  );
  await expect(selected(page)).toHaveCount(1);
  await shot(page, "section-added");
});

test("the layout of a selected section changed", async ({ page }) => {
  await open(page);
  // The contact section has no video or image, so nothing in the preview
  // loads late and moves (the top banner's video does).
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await sectionsRegion(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await chooseOption(page, "Layout of Contact", "Split");
  await expect(page.getByRole("status")).toHaveText(
    "Contact layout changed to Split.",
  );
  await expect(selected(page)).toHaveCount(1);
  await shot(page, "layout-changed");
});

/**
 * P4.3: the copy form of the selected section. The Contact page again (no
 * video or image in what it draws), with its Contact section selected.
 */
async function openContactForm(page: Page) {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await sectionsRegion(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  const form = page.getByRole("region", { name: "Edit Contact" });
  await expect(form).toBeVisible();
  await expect(selected(page)).toHaveCount(1);
  return form;
}

test("a custom section's blocks: a columns block added, one text changed (P8.3b)", async ({
  page,
}) => {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  const sections = sectionsRegion(page);
  await sections.getByRole("button", { name: /^Contact/ }).click();
  await sections.getByRole("button", { name: "Add Custom Section" }).click();
  const form = page.getByRole("region", { name: /^Edit Custom section/ });
  const blocks = form.getByRole("group", { name: "Blocks" }).first();
  await blocks
    .getByRole("combobox", { name: "Kind of block to add" })
    .last()
    .click();
  await page.getByRole("option", { name: "Columns", exact: true }).click();
  await blocks.getByRole("button", { name: "Add Block" }).last().click();
  await expect(page.getByRole("status")).toHaveText("Block 3: Columns added.");
  await blocks
    .getByRole("group", { name: "Block 2: Text" })
    .getByLabel(/^Text/)
    .fill("Three stages, and you see the work at the end of each one.");
  await blocks
    .getByRole("group", { name: "Block 3: Columns" })
    .scrollIntoViewIfNeeded();
  await shot(page, "custom-blocks");
});

test("the items of a gallery, one caption changed (P8.2b)", async ({
  page,
}) => {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await page
    .getByRole("region", { name: /^Sections on/ })
    .getByRole("button", { name: /^Gallery/ })
    .click();
  const panel = page.getByRole("region", { name: "Gallery Items" });
  await panel
    .getByRole("textbox", { name: "Caption of item 2" })
    .fill("Poster for a jazz night");
  await panel.scrollIntoViewIfNeeded();
  await shot(page, "gallery-items");
});

test("the blog posts panel: a new post with a title and a refused address (P8.5a)", async ({
  page,
}) => {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  const sections = page.getByRole("region", { name: /^Sections on/ });
  await sections.getByRole("button", { name: /^Contact/ }).click();
  // The library's Blog is added after the selected section, and selected.
  await sections.getByRole("button", { name: "Add Blog" }).click();
  const panel = page.getByRole("region", { name: "Blog Posts" });
  await panel.getByRole("button", { name: "New Post" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "New post added as a draft.",
  );
  const post = panel.getByRole("group", { name: /^Post:/ });
  await post.getByLabel("Title").fill("Opening hours over the holidays");
  // A fixed date, so the picture does not change with the day it is taken.
  await post.getByLabel("Date").fill("2026-12-04");
  await panel.getByRole("button", { name: "New Post" }).click();
  // The second new post cannot take the first one's address.
  await panel
    .getByRole("group", { name: /^Post:/ })
    .getByLabel("Date")
    .fill("2026-12-04");
  await panel
    .getByRole("group", { name: /^Post:/ })
    .getByLabel("Address")
    .fill("new-post");
  await expect(panel.getByText("Another post has this address.")).toBeVisible();
  await panel.scrollIntoViewIfNeeded();
  await shot(page, "blog-posts");
});

test("a draft post's own page in the preview, its Markdown text typed (P8.5b)", async ({
  page,
}) => {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  const sections = page.getByRole("region", { name: /^Sections on/ });
  await sections.getByRole("button", { name: /^Contact/ }).click();
  await sections.getByRole("button", { name: "Add Blog" }).click();
  const panel = page.getByRole("region", { name: "Blog Posts" });
  await panel.getByRole("button", { name: "New Post" }).click();
  const post = panel.getByRole("group", { name: /^Post:/ });
  await post.getByLabel("Title").fill("How we work with new clients");
  await post.getByLabel("Date").fill("2026-12-04");
  await post.getByLabel("Tags").fill("process, clients");
  await post
    .getByLabel(/^Text/)
    .fill(
      [
        "Every company starts with **one conversation**.",
        "",
        "## The three stages",
        "",
        "- We listen",
        "- We sketch",
        "- We build",
        "",
        "Read more on [our studio page](https://studio-north.example).",
      ].join("\n"),
    );
  const frame = page.frameLocator("iframe");
  await expect(
    frame.getByRole("heading", {
      level: 1,
      name: "How we work with new clients",
    }),
  ).toBeVisible();
  await expect(
    frame.getByRole("heading", { level: 2, name: "The three stages" }),
  ).toBeVisible();
  await post.getByLabel(/^Text/).scrollIntoViewIfNeeded();
  await shot(page, "blog-post-preview");
});

test("the copy form of the selected section", async ({ page }) => {
  await openContactForm(page);
  await shot(page, "copy-form");
});

test("the copy form after an edit: the preview shows the new text", async ({
  page,
}) => {
  const form = await openContactForm(page);
  await form
    .getByRole("textbox", { name: "Heading (required)" })
    .fill("Come and say hello");
  await expect(
    page.frameLocator("iframe").getByRole("heading", {
      name: "Come and say hello",
    }),
  ).toBeVisible();
  await expect(selected(page)).toHaveCount(1);
  await shot(page, "copy-edited");
});

test("the copy form with problems: tied to their fields, preview keeps the last good text", async ({
  page,
}) => {
  const form = await openContactForm(page);
  await form.getByRole("textbox", { name: "Heading (required)" }).fill("");
  await form
    .getByRole("textbox", { name: "Email address" })
    .fill("not an email");
  await expect(form.getByText(/^2 problems\./)).toBeVisible();
  await expect(selected(page)).toHaveCount(1);
  await shot(page, "copy-problems");
});

/**
 * P4.4: the media picker. The Services page (a section with item images and no
 * video, so nothing loads late) with its Services section selected. The
 * fixture host has no uploads, so the picker shows the library and says
 * uploads are not available here; the upload and video forms are covered by
 * the component and e2e tests, where a host exists.
 */
async function openServicesMedia(page: Page) {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Services/ })
    .click();
  await sectionsRegion(page)
    .getByRole("button", { name: /^Services/ })
    .click();
  const form = page.getByRole("region", { name: "Edit Services" });
  await expect(form).toBeVisible();
  await expect(selected(page)).toHaveCount(1);
  return form;
}

test("the media picker open on an image slot", async ({ page }) => {
  const form = await openServicesMedia(page);
  await form
    .getByRole("button", { name: /^(Choose|Replace) Image$/ })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: /^Choose media for/ }),
  ).toBeFocused();
  await shot(page, "media-picker");
});

test("an image chosen from the library", async ({ page }) => {
  const form = await openServicesMedia(page);
  await form
    .getByRole("button", { name: /^(Choose|Replace) Image$/ })
    .first()
    .click();
  // Choosing an image uses it and closes the picker (P3.19), so the radio is
  // gone before `check()` could confirm it: click it, then check the outcome.
  await page.getByRole("radio", { name: /^Use / }).last().click();
  await expect(
    page.getByRole("heading", { name: /^Choose media for/ }),
  ).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("chosen for");
  await expect(selected(page)).toHaveCount(1);
  await shot(page, "media-chosen");
});

test("the details of a chosen image with a missing alt text", async ({
  page,
}) => {
  const form = await openServicesMedia(page);
  await form.getByRole("button", { name: "Edit Details" }).first().click();
  await page.getByRole("textbox", { name: /^Alt text/ }).fill("");
  await page.getByRole("button", { name: "Save Details" }).click();
  await expect(page.getByText("Enter alt text.")).toBeVisible();
  await shot(page, "media-details-problem");
});

/**
 * P4.5: the design panel. The Contact page again (nothing in it loads late).
 * The panel is in every shot above; these show it after choices: a colour, a
 * font, corners and buttons changed; a colour that is too faint with its
 * warning and suggested shade; and a large type scale that does not grow.
 */
async function openDesign(page: Page) {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await expect(
    page
      .frameLocator('iframe[title="Preview of the Contact page"]')
      .getByRole("main"),
  ).toBeVisible();
  const design = page.getByRole("region", { name: "Design" });
  await expect(design).toBeVisible();
  return design;
}

test("the template panel after Heritage was chosen on a hand-edited site (P10.2)", async ({
  page,
}) => {
  await openDesign(page);
  const panel = page.getByRole("region", { name: "Template" });
  await panel.getByRole("radio", { name: "Heritage" }).check();
  await panel.getByRole("button", { name: "Apply Template" }).click();
  await expect(panel.getByRole("alert")).toContainText("Your content stays");
  await shot(page, "template-asked");
  await panel.getByRole("button", { name: "Replace My Settings" }).click();
  await expect(panel.getByText("Current template: Heritage.")).toBeVisible();
  await shot(page, "template-applied");
});

test("the design panel after a colour, a font, corners and buttons were changed", async ({
  page,
}) => {
  const design = await openDesign(page);
  await design
    .getByRole("textbox", { name: "Primary colour", exact: true })
    .fill("#0b6e4f");
  await chooseOptionIn(page, design, "Heading font", "Lora");
  await chooseOptionIn(page, design, "Corners", "Pill");
  await chooseOptionIn(page, design, "Buttons", "Soft");
  await expect(page.getByRole("status")).toContainText(
    "Buttons changed to Soft",
  );
  await shot(page, "design-edited");
});

test("the design panel with a colour that is too faint, its warning and suggested shade", async ({
  page,
}) => {
  const design = await openDesign(page);
  await design
    .getByRole("textbox", { name: "Primary colour", exact: true })
    .fill("#ffeb99");
  await expect(design.getByText(/^Primary colour #ffeb99 has/)).toBeVisible();
  await expect(
    design.getByRole("button", { name: /^Set Primary Colour to #/ }),
  ).toBeVisible();
  await shot(page, "design-warning");
});

test("the design panel with a large type scale that does not grow", async ({
  page,
}) => {
  const design = await openDesign(page);
  await chooseOptionIn(page, design, "Heading scale", "Perfect fifth (1.5)");
  await chooseOptionIn(page, design, "Body text size", "22 px");
  await design
    .getByRole("checkbox", { name: "Headings grow with the screen width" })
    .uncheck();
  await expect(design.getByText(/on every screen/)).toBeVisible();
  await shot(page, "design-large-fixed");
});

/**
 * P4.6: device previews. The Contact page, with the preview as a phone and as a
 * tablet: the frame has the device's real width (390 and 768px), so a pane
 * narrower than that scrolls sideways. The device control is in every shot above
 * (desktop, pressed).
 */
for (const [name, label] of [
  ["phone", "Phone"],
  ["tablet", "Tablet"],
] as const) {
  test(`the preview as a ${name}`, async ({ page }) => {
    await openDesign(page);
    const button = page
      .getByRole("group", { name: "Preview size" })
      .getByRole("button", { name: new RegExp(`^${label}`) });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("status")).toContainText("Preview size:");
    await shot(page, `device-${name}`);
  });
}

/**
 * P4.7: the save and undo group (in every shot above, at rest). The Contact
 * page, after a section was added (unsaved, and this fixed example cannot save,
 * so it says so; Undo is available) and after the undo (clean, Redo is
 * available). The states with a stored site (a kept draft, a draft found, a
 * saved version, a refusal) need the test actor and are checked in the e2e.
 */
async function addServicesOnContact(page: Page) {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  const sections = sectionsRegion(page);
  await sections.getByRole("button", { name: /^Contact/ }).click();
  await sections.getByRole("button", { name: "Add Services" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Services added at position 3 of 4 and selected.",
  );
  await expect(selected(page)).toHaveCount(1);
}

test("unsaved changes on a host that cannot save, with Undo available", async ({
  page,
}) => {
  await addServicesOnContact(page);
  await expect(
    page
      .locator('span[aria-hidden="true"]')
      .filter({ hasText: /^Unsaved changes\. Saving is not available/ }),
  ).toBeVisible();
  await shot(page, "save-unsaved");
});

test("after an undo: no changes, Redo available", async ({ page }) => {
  await addServicesOnContact(page);
  await page.getByRole("button", { name: "Undo Last Change" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Undone. Nothing more to undo.",
  );
  await expect(page.locator('span[aria-live="polite"]')).toHaveText(
    "No changes.",
  );
  await shot(page, "save-undone");
});

/**
 * P4.8: the fixed example has no repository, so history controls are hidden.
 * Stored history states contain real dates and are covered by component and
 * end-to-end tests instead of screenshots.
 */
test("the fixed example has no version history controls", async ({ page }) => {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await expect(
    page.getByRole("button", { name: "Show Version History" }),
  ).toHaveCount(0);
  await shot(page, "history-unavailable");
});

async function openContact(page: Page) {
  await open(page);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
}

test("the navigation panel after a link was renamed and a web address added", async ({
  page,
}) => {
  await openContact(page);
  const nav = page.getByRole("region", { name: "Navigation" });
  await nav
    .getByRole("textbox", { name: "Navbar link 1 text" })
    .fill("Welcome");
  await chooseOptionIn(page, nav, "New footer link goes to", "A web address");
  await nav
    .getByRole("textbox", { name: "New footer link text" })
    .fill("Journal");
  await nav
    .getByRole("textbox", { name: "New footer link web address" })
    .fill("not an address");
  await nav.getByRole("button", { name: "Add Link to Footer" }).click();
  await expect(nav.getByRole("alert")).toBeVisible();
  await nav.scrollIntoViewIfNeeded();
  await shot(page, "navigation-edited");
});

test("the search panel with a page override, a long description and a refused template", async ({
  page,
}) => {
  await openContact(page);
  const seo = page.getByRole("region", { name: "Search and sharing" });
  await seo
    .getByRole("textbox", { name: "Page title override" })
    .fill("Talk to the studio");
  await seo
    .getByRole("textbox", { name: "Page description override" })
    .fill("A long description. ".repeat(12));
  await seo.getByRole("textbox", { name: "Title template" }).fill("");
  await expect(seo.getByText("Enter a title template.")).toBeVisible();
  await seo.scrollIntoViewIfNeeded();
  await shot(page, "seo-edited");
});
