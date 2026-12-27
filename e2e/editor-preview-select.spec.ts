import { expect, test } from "@playwright/test";
import { blockOtherHosts } from "./support/questionnaire";
import { chooseOptionIn } from "./support/select";

/**
 * Clicking in the preview selects the section under the click, wherever in the
 * section it lands (a heading, a paragraph, a button), and the section's panel
 * opens. A real browser, on the fixed-data editor (no server, no database).
 */

async function open(page: import("@playwright/test").Page) {
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  await expect(
    page.getByRole("heading", { level: 1, name: "Editing Studio North" }),
  ).toBeVisible();
  return page.frameLocator('iframe[title^="Preview of the"]');
}

test("a click on a section's heading selects that section and opens its panel", async ({
  page,
}) => {
  const preview = await open(page);
  // Nothing is selected yet: the section's own panel is not open. (The
  // editor's side column is also named "Edit panels", so the check names the
  // section's region rather than any label that starts with "Edit ".)
  const sectionPanel = page.getByRole("region", { name: /^Edit Top banner/i });
  await expect(preview.locator("[data-editor-selected]")).toHaveCount(0);
  await expect(sectionPanel).toHaveCount(0);
  await preview.getByRole("heading", { level: 1 }).click();
  await expect(preview.locator("[data-editor-selected]")).toHaveCount(1);
  await expect(sectionPanel).toBeVisible();
});

test("a click on a button inside a section selects it and does not follow it", async ({
  page,
}) => {
  const preview = await open(page);
  const button = preview.locator("main a").first();
  const before = page.url();
  await button.click();
  await expect(preview.locator("[data-editor-selected]")).toHaveCount(1);
  expect(page.url()).toBe(before);
  await expect(page.getByRole("region", { name: /^Edit / })).toBeVisible();
});

test("a click on another section moves the selection", async ({ page }) => {
  const preview = await open(page);
  await preview.getByRole("heading", { level: 1 }).click();
  await expect(
    page.getByRole("region", { name: /^Edit Top banner/i }),
  ).toBeVisible();
  await preview.getByRole("heading", { level: 2 }).first().click();
  await expect(preview.locator("[data-editor-selected]")).toHaveCount(1);
  await expect(
    page.getByRole("region", { name: /^Edit Top banner/i }),
  ).toHaveCount(0);
  await expect(page.getByRole("region", { name: /^Edit / })).toBeVisible();
});

test("a click on a link in the header still opens that page", async ({
  page,
}) => {
  const preview = await open(page);
  await preview
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Services" })
    .click();
  await expect(
    page
      .getByRole("navigation", { name: "Pages" })
      .getByRole("button", { name: /^Services/ }),
  ).toHaveAttribute("aria-current", "page");
});

// P3.16: the section's own look, from the page itself: click the headline,
// change its size, colour and font; only that section changes.
test("click the headline, then change its size, colours and font: the preview shows each change, and only that section changes", async ({
  page,
}) => {
  const preview = await open(page);
  const h1 = preview.getByRole("heading", { level: 1 });
  const sizeOf = async () =>
    parseFloat(await h1.evaluate((el) => getComputedStyle(el).fontSize));
  const otherHeading = preview.getByRole("heading", { level: 2 }).first();
  const otherBefore = await otherHeading.evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.fontSize, style.color, style.fontFamily].join("|");
  });

  await h1.click();
  const box = page.getByRole("group", { name: /Style of this section/ });
  await expect(box).toBeVisible();

  await chooseOptionIn(page, box, "Heading size", "lg");
  const small = await sizeOf();
  await chooseOptionIn(page, box, "Heading size", "4xl");
  await expect.poll(sizeOf).toBeGreaterThan(small);

  await box
    .getByRole("textbox", { name: "Text colour", exact: true })
    .fill("#ff0000");
  await expect(h1).toHaveCSS("color", "rgb(255, 0, 0)");

  await box
    .getByRole("textbox", { name: "Background colour", exact: true })
    .fill("#101820");
  const wrapper = preview.locator("[data-section-style]");
  await expect(wrapper).toHaveCount(1);
  await expect(wrapper).toHaveCSS("background-color", "rgb(16, 24, 32)");

  await chooseOptionIn(page, box, "Heading font", "Lora");
  await expect(h1).toHaveCSS("font-family", /Lora/);

  // Only this section changed.
  expect(
    await otherHeading.evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.fontSize, style.color, style.fontFamily].join("|");
    }),
  ).toBe(otherBefore);

  // Reset puts it back.
  await box.getByRole("button", { name: "Reset to Site Style" }).click();
  await expect(preview.locator("[data-section-style]")).toHaveCount(0);
  await expect(h1).not.toHaveCSS("color", "rgb(255, 0, 0)");
});
