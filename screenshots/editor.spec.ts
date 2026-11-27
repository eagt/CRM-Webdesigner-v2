import { expect, test, type Page } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";

/**
 * P4.1: the editor shell at every width (one Playwright project each,
 * `screenshots/widths.ts`): the first page, and another page with a section
 * selected (the outline in the preview). The shell is fixed data on
 * `/dev/editor/fixture/<fixture>` (no server, no database, no AI), with the
 * studio fixture, which has hidden and not-yet-designed sections.
 *
 * Stable by construction, as the other screenshot tests: our own production
 * build, every request to another host refused (so the preview's web fonts and
 * the fixture's images are not loaded and the system fonts show), reduced
 * motion.
 */

/** The page list (a section can have the same name as a page: "Contact"). */
const pagesNav = (page: Page) =>
  page.getByRole("navigation", { name: "Pages" });

async function open(page: Page) {
  const attempts = await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dev/editor/fixture/valid-studio");
  await expect(
    page.getByRole("heading", { level: 1, name: "Editing Studio North" }),
  ).toBeVisible();
  await expect(page.frameLocator("iframe").getByRole("main")).toBeVisible();
  return attempts;
}

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`editor-${name}.png`, { fullPage: true });

test("the first page", async ({ page }) => {
  const attempts = await open(page);
  await shot(page, "home");
  // The font stylesheet of the preview and the images of the fixture were
  // refused; nothing else left the machine.
  expect(
    [...new Set(attempts.map((url) => new URL(url).hostname))].sort(),
  ).toEqual(["assets.studio-north.example", "fonts.googleapis.com"]);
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
