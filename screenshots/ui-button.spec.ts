import { expect, test } from "@playwright/test";

// UI1.4: the shadcn Button in every variant and size, state by state. The page
// is a development preview (`/dev/ui-button`), not a product screen.
test("button preview", async ({ page }) => {
  await page.goto("/dev/ui-button");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page).toHaveScreenshot("ui-button.png", { fullPage: true });
});
