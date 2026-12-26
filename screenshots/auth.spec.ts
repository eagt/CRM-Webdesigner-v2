import { expect, test, type Page } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";

/**
 * P5.1: the sign-in, set-password and invitation screens at every width (one
 * Playwright project each, `screenshots/widths.ts`), on fixed data
 * (`/dev/auth/<state>`: the forms use fake actions, so no server, session or
 * database is touched). The refused and link-ready states are reached by
 * pressing the button, as a person would.
 */

async function open(page: Page, state: string) {
  const attempts = await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/dev/auth/${state}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return attempts;
}

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`auth-${name}.png`, { fullPage: true });

test("sign in, empty and refused", async ({ page }) => {
  const attempts = await open(page, "sign-in");
  await shot(page, "sign-in");
  await open(page, "sign-in-refused");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.locator("main [role='alert']")).toBeVisible();
  await shot(page, "sign-in-refused");
  expect(attempts).toEqual([]);
});

test("choose a password, empty and refused", async ({ page }) => {
  const attempts = await open(page, "set-password");
  await shot(page, "set-password");
  await open(page, "set-password-refused");
  await page.getByRole("button", { name: "Save Password" }).click();
  await expect(page.locator("main [role='alert']")).toBeVisible();
  await shot(page, "set-password-refused");
  expect(attempts).toEqual([]);
});

test("invite a person, empty and with the link ready", async ({ page }) => {
  const attempts = await open(page, "invite");
  await shot(page, "invite");
  await open(page, "invite-link");
  await page.getByRole("button", { name: "Make Invitation Link" }).click();
  await expect(page.getByLabel("Invitation link")).toBeVisible();
  await shot(page, "invite-link");
  expect(attempts).toEqual([]);
});
