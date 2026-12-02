import { expect, test, type Page } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";

/**
 * P3.6: the states of the generation screen at every width (one Playwright
 * project each, `screenshots/widths.ts`): working, failed three ways, done, done
 * with a warning, and the question before writing the whole site again. The
 * states are fixed data on `/dev/generation/<state>` (no server, no AI). The
 * ready state is the questionnaire's completion page (`questionnaire.spec.ts`).
 *
 * Stable by construction, as the other screenshot tests: our own production
 * build, every request to another host refused, system fonts, reduced motion.
 */

async function open(page: Page, state: string) {
  const attempts = await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/dev/generation/${state}`);
  await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
  return attempts;
}

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`generation-${name}.png`, { fullPage: true });

for (const state of [
  "working",
  "working-section",
  "error-ai-not-set-up",
  "error-saved-answers",
  "error-conflict",
  "done",
  "done-warnings",
]) {
  test(`state ${state}`, async ({ page }) => {
    const attempts = await open(page, state);
    await shot(page, state);
    expect(attempts).toEqual([]);
  });
}

test("asking before writing the whole site again", async ({ page }) => {
  const attempts = await open(page, "done");
  await page
    .getByRole("button", { name: "Write the Whole Site Again" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Write the whole site again?" }),
  ).toBeVisible();
  await shot(page, "confirm-all");
  expect(attempts).toEqual([]);
});

test("asking before writing again, with what is replaced and kept (P4.12)", async ({
  page,
}) => {
  const attempts = await open(page, "done-team-work");
  await page
    .getByRole("button", { name: "Write the Whole Site Again" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Write the whole site again?" }),
  ).toBeVisible();
  await shot(page, "confirm-all-team-work");
  expect(attempts).toEqual([]);
});
