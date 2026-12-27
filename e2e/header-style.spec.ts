import { expect, test } from "@playwright/test";
import { blockOtherHosts } from "./support/questionnaire";
import { chooseOptionIn } from "./support/select";

/**
 * X.14 in a real browser, on the fixed-data editor (no server, no database):
 * the header is chosen in the preview, styled in its panel, and the preview
 * changes without loading again.
 */

test("choose the header in the preview and style it", async ({ page }) => {
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  const frame = page.locator('iframe[title^="Preview of the"]');
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  const header = preview.locator("header.site-header");
  const panel = page
    .getByRole("complementary", { name: "Edit panels" })
    .getByRole("region", { name: "Navbar style" });

  await header.click({ position: { x: 5, y: 5 } });
  await expect(header).toHaveAttribute("data-editor-selected", "");
  await expect(panel).toBeInViewport();

  await frame.evaluate((node: HTMLIFrameElement & { loads?: number }) => {
    node.loads = 0;
    node.addEventListener("load", () => (node.loads = node.loads! + 1));
  });
  await panel
    .getByRole("textbox", { name: "Navbar background colour", exact: true })
    .fill("#102a43");
  await panel
    .getByRole("textbox", { name: "Navbar text colour", exact: true })
    .fill("#ffffff");
  await chooseOptionIn(page, panel, "Navbar height", "Tall");

  await expect(header).toHaveCSS("background-color", "rgb(16, 42, 67)");
  await expect(header.locator(".site-header__name")).toHaveCSS(
    "color",
    "rgb(255, 255, 255)",
  );
  await expect(header).toHaveCSS("padding-top", "32px");
  expect(
    await frame.evaluate(
      (node: HTMLIFrameElement & { loads?: number }) => node.loads,
    ),
  ).toBe(0);

  await panel.getByRole("button", { name: "Reset to Site Style" }).click();
  await expect(header).not.toHaveCSS("background-color", "rgb(16, 42, 67)");
});
