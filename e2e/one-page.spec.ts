import { expect, test, type Page } from "@playwright/test";
import { loadOnePageSite } from "@/app/(site)/dev/site/one-page-site";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";

/**
 * P3.20c: a one-page site (P3.18) in a real browser. Every page of the spec is
 * a group on one page; a click on a menu link shows that group alone, a scroll
 * brings the whole page back with that group kept in view, and Back follows
 * the address. The page is drawn by `renderPageHtml` (as the export does,
 * script included) and served from a route of the test.
 */

const spec = loadOnePageSite();
const HTML = renderPageHtml(spec, "", { sectionCss: readSectionCss() });
const groups = (page: Page) => page.locator("main [data-page-group]");
const visibleGroups = (page: Page) =>
  page.locator("main [data-page-group]:visible");

async function open(page: Page) {
  await page.route("**/one-page-test", (route) =>
    route.fulfill({ contentType: "text/html", body: HTML }),
  );
  await page.goto("/one-page-test");
}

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

test("shows every page as a group, one group on a menu click, and the whole page again on scroll", async ({
  page,
}) => {
  await open(page);
  await expect(groups(page)).toHaveCount(spec.pages.length);
  await expect(visibleGroups(page)).toHaveCount(spec.pages.length);
  expect(await axeViolations(page)).toEqual([]);

  const menu = page.getByRole("navigation", { name: "Main" });
  await menu.getByRole("link", { name: "Services" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-single", "");
  await expect(visibleGroups(page)).toHaveCount(1);
  await expect(visibleGroups(page).first()).toHaveAttribute("id", "services");
  expect(new URL(page.url()).hash).not.toBe("");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // The group fades in over 300 ms; contrast is measured once it is in.
  await visibleGroups(page)
    .first()
    .evaluate((group) =>
      Promise.all(group.getAnimations().map((animation) => animation.finished)),
    );
  expect(await axeViolations(page)).toEqual([]);

  // A scroll right after the click is its momentum and is ignored; a later
  // one brings the whole page back with the group still in view.
  await page.waitForTimeout(600);
  await page.mouse.wheel(0, 200);
  await expect(page.locator("main")).not.toHaveAttribute("data-single");
  await expect(visibleGroups(page)).toHaveCount(spec.pages.length);
  await expect(visibleGroups(page).nth(1)).toBeInViewport();
});

test("Back after a menu click shows the whole page again", async ({ page }) => {
  await open(page);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Contact" })
    .click();
  await expect(visibleGroups(page)).toHaveCount(1);
  await page.goBack();
  await expect(visibleGroups(page)).toHaveCount(spec.pages.length);
});

test("a link to a page inside a section opens that page's group", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("link", { name: "Ask about identity" }).click();
  expect(new URL(page.url()).hash).toBe("#contact");
  await expect(visibleGroups(page)).toHaveCount(1);
  await expect(visibleGroups(page).first()).toHaveAttribute("id", "contact");
});
