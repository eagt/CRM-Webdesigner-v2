import { expect, test } from "@playwright/test";

test("form controls preview", async ({ page }) => {
  await page.goto("/dev/ui-forms");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page).toHaveScreenshot("ui-forms.png", { fullPage: true });
});
