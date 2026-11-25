import { expect, test } from "@playwright/test";

// Sample screenshot test (P0.2a). It runs once per width project. Section
// variants and templates follow the same pattern from P2.10 on.
test("home page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page).toHaveScreenshot("home.png", { fullPage: true });
});
