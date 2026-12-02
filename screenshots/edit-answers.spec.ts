import { expect, test, type Page } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";

/**
 * P4.11: the edit-answers screen at every width (one Playwright project each,
 * `screenshots/widths.ts`), on fixed data (`/dev/answers/fixture/<state>`, no
 * server, no database, no AI): the form with the stored answers, a site with
 * none, and "saving is not available" on the fixed example. Stored states
 * (saved, conflict) are covered by the component and e2e tests.
 */

async function open(page: Page, state: string) {
  const attempts = await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/dev/answers/fixture/${state}`);
  await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
  return attempts;
}

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`edit-answers-${name}.png`, {
    fullPage: true,
  });

test("a site with answers opens the form", async ({ page }) => {
  const attempts = await open(page, "with-answers");
  await shot(page, "form");
  expect(attempts).toEqual([]);
});

test("a site with no answers says so", async ({ page }) => {
  const attempts = await open(page, "none");
  await shot(page, "none");
  expect(attempts).toEqual([]);
});

test("saving is unavailable on the fixed example", async ({ page }) => {
  await open(page, "with-answers");
  for (let i = 0; i < 6; i++) {
    await page.getByRole("button", { name: /^(Next|Review Answers)$/ }).click();
  }
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(
    page.getByRole("heading", { name: "Saving is not available here" }),
  ).toBeVisible();
  await shot(page, "unavailable");
});
