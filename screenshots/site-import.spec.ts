import { expect, test, type Page } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";

/**
 * P7.5: the confirm step of the site import at every width (one Playwright
 * project each, `screenshots/widths.ts`): colours and fonts read from a site
 * (a theme colour, an unlisted font), a brand colour too light to read (moved
 * by the contrast check), and a site that gave nothing (the template's). Fixed
 * data on `/dev/site-import/<state>`: no site is read, no server, no AI.
 *
 * Stable by construction, as the other screenshot tests: our own production
 * build, every request to another host refused, system fonts, reduced motion.
 */

async function open(page: Page, state: string) {
  const attempts = await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/dev/site-import/${state}`);
  await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
  return attempts;
}

for (const state of ["suggested", "adjusted", "nothing-found"]) {
  test(`state ${state}`, async ({ page }) => {
    const attempts = await open(page, state);
    await expect(page).toHaveScreenshot(`site-import-${state}.png`, {
      fullPage: true,
    });
    expect(attempts).toEqual([]);
  });
}

/**
 * P7.10: the import screen around the confirm step, in each state, at every
 * width: the address (empty, and refused), reading, the confirm step with
 * notes on what was not read, a failure, and the imported site. Fixed data on
 * `/dev/import-screen/<state>`: no site is read, no server, no AI.
 */
for (const state of [
  "address",
  "address-error",
  "reading",
  "confirm-notes",
  "failed",
  "done",
  // P7.11: Import Again (what is kept, a conflict, imported again).
  "again-ready",
  "again-failed",
  "again-done",
]) {
  test(`import screen ${state}`, async ({ page }) => {
    const attempts = await blockOtherHosts(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/dev/import-screen/${state}`);
    await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
    await expect(page).toHaveScreenshot(`import-screen-${state}.png`, {
      fullPage: true,
    });
    expect(attempts).toEqual([]);
  });
}
