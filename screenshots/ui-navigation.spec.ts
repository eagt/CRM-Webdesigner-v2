import { expect, test } from "@playwright/test";

// UI2.3: Tabs, Table, Card, Separator, Dropdown Menu and Sidebar on the
// `/dev/ui-navigation` preview. Below 768px the Sidebar is a closed dialog
// behind its toggle; from 768px it is open beside the page.
test("navigation preview", async ({ page }) => {
  await page.goto("/dev/ui-navigation");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page).toHaveScreenshot("ui-navigation.png", { fullPage: true });
});

test("open menu", async ({ page }) => {
  await page.goto("/dev/ui-navigation");
  await page.getByRole("button", { name: "Account Menu" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page).toHaveScreenshot("ui-navigation-menu.png");
});
