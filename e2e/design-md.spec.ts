import { expect, test } from "@playwright/test";
import { blockOtherHosts } from "./support/questionnaire";

test("reviews and applies DESIGN.md as an undoable draft", async ({ page }) => {
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  const panel = page.getByRole("region", { name: "Import Styles" });
  const input = panel.getByLabel("Choose DESIGN.md");
  expect(
    await input.evaluate((el) =>
      parseFloat(getComputedStyle(el, "::file-selector-button").minHeight),
    ),
  ).toBeGreaterThanOrEqual(44);
  await input.setInputFiles({
    name: "DESIGN.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "## Colours\n- Primary: #ffff00\n## Fonts\n- Body: Evil Font\n## Spacing\n- Gap: 19px\n## Guidelines\n- <img src=x onerror=alert(1)>",
    ),
  });
  await expect(panel.getByText("Adjusted", { exact: true })).toBeVisible();
  await expect(panel.getByText(/spacing.gap: 19px/)).toBeVisible();
  await expect(panel.getByText(/unlisted font/)).toBeVisible();
  await expect(panel.locator("img")).toHaveCount(0);
  await panel.getByRole("button", { name: "Apply DESIGN.md" }).click();
  await expect(page.getByRole("status")).toContainText("DESIGN.md applied");
  await page.getByRole("button", { name: "Undo Last Change" }).click();
});

test("long untrusted values fit on a small screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  const panel = page.getByRole("region", { name: "Import Styles" });
  await panel.getByLabel("Choose DESIGN.md").setInputFiles({
    name: "DESIGN.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(`## Fonts\n- Body: ${"x".repeat(500)}`),
  });
  await expect(panel.getByText("Ignored", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});
