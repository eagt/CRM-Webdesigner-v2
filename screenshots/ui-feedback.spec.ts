import { expect, test } from "@playwright/test";

test("feedback preview", async ({ page }) => {
  await page.goto("/dev/ui-feedback");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page).toHaveScreenshot("ui-feedback.png", { fullPage: true });
});

test("open dialog", async ({ page }) => {
  await page.goto("/dev/ui-feedback");
  await page.getByRole("button", { name: "Open Dialog" }).click();
  await expect(
    page.getByRole("dialog", { name: "Confirm action" }),
  ).toBeVisible();
  await expect(page).toHaveScreenshot("ui-feedback-dialog.png");
});

test("open tooltip", async ({ page }) => {
  await page.goto("/dev/ui-feedback");
  const help = page.getByRole("button", { name: "Help" });
  await expect(help).toHaveAttribute("aria-describedby", /.+/);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tooltip")).toBeVisible();
  await expect(page).toHaveScreenshot("ui-feedback-tooltip.png");
});

test("visible toast", async ({ page }) => {
  await page.goto("/dev/ui-feedback");
  await expect(page.getByRole("button", { name: "Help" })).toHaveAttribute(
    "aria-describedby",
    /.+/,
  );
  await page.getByRole("button", { name: "Show Toast" }).click();
  await expect(page.getByText("Changes saved")).toBeVisible();
  await expect(page).toHaveScreenshot("ui-feedback-toast.png");
});
