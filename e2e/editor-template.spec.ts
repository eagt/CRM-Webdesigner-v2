import { expect, test } from "@playwright/test";
import { blockOtherHosts } from "./support/questionnaire";

/**
 * P10.2 in a real browser, on the fixed-data editor (no server, no database):
 * pick a template, the preview changes in place and the words stay. Saving a
 * version is tested with a fake host in tests/editor/template-panel.test.tsx.
 */

test("switch template in the editor and keep the content", async ({ page }) => {
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  const frame = page.locator('iframe[title^="Preview of the"]');
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  const panel = page
    .getByRole("complementary", { name: "Edit panels" })
    .getByRole("region", { name: "Template" });

  const heading = preview.getByRole("heading", { level: 1 });
  const words = await heading.textContent();
  expect(words).toBeTruthy();
  const colourBefore = await preview
    .locator("body")
    .evaluate((el) => getComputedStyle(el).fontFamily);

  await frame.evaluate((node: HTMLIFrameElement & { loads?: number }) => {
    node.loads = 0;
    node.addEventListener("load", () => (node.loads = node.loads! + 1));
  });

  // The fixture's site follows no known template, so its settings are named first.
  await panel.getByRole("radio", { name: "Heritage" }).check();
  await panel.getByRole("button", { name: "Apply Template" }).click();
  await expect(panel.getByRole("alert")).toContainText("Your content stays");
  await panel.getByRole("button", { name: "Replace My Settings" }).click();

  await expect(panel.getByText("Current template: Heritage.")).toBeVisible();
  await expect(heading).toHaveText(words!);
  // The fixture's own colours and fonts are kept; the shape is the template's.
  await expect(preview.locator("body")).toHaveCSS("font-family", colourBefore);
  expect(
    await frame.evaluate(
      (node: HTMLIFrameElement & { loads?: number }) => node.loads,
    ),
  ).toBe(0);
});
