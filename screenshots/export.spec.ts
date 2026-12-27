import { expect, test, type Page } from "@playwright/test";
import { chooseOption } from "../e2e/support/select";
import { blockOtherHosts } from "../e2e/support/questionnaire";

/**
 * P9.8b: the export screen at every width (one Playwright project each,
 * `screenshots/widths.ts`), on fixed data (`/dev/export/<state>`: nothing is
 * read from a database and no session is needed). The check is fake there, so
 * the summary, the large warning and the form problems are shown on request.
 */

async function open(page: Page, state: string) {
  const attempts = await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/dev/export/${state}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return attempts;
}

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`export-${name}.png`, { fullPage: true });

async function noSideScroll(page: Page) {
  const wider = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(wider, "no horizontal scroll").toBe(false);
}

/** Every button and link-button is at least 24px (WCAG 2.2 AA 2.5.8). */
async function targetsOk(page: Page) {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll("main button, main a")]
      .map((n) => ({ n: n.textContent, r: n.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.width < 24 || r.height < 24))
      .map(({ n }) => n),
  );
  expect(small, "targets of at least 24px").toEqual([]);
}

test("an administrator: the screen, with a request waiting, and with access open", async ({
  page,
}) => {
  const attempts = await open(page, "admin");
  await shot(page, "admin");
  await noSideScroll(page);
  await targetsOk(page);
  await open(page, "admin-request");
  await shot(page, "admin-request");
  await noSideScroll(page);
  await open(page, "admin-open");
  await shot(page, "admin-open");
  await noSideScroll(page);
  expect(attempts).toEqual([]);
});

test("a checked export, a large one, and one with forms that cannot be exported", async ({
  page,
}) => {
  const attempts = await open(page, "admin");
  await chooseOption(page, "Site to export", "Fennel & Flour Market Stall");
  await chooseOption(page, "Site to export", "Fennel & Flour Bakery");
  await page.getByRole("button", { name: "Check Export" }).click();
  await expect(
    page.getByRole("button", { name: "Download Zip" }),
  ).toBeVisible();
  await shot(page, "checked");
  await noSideScroll(page);

  await open(page, "admin-large");
  await page.getByRole("button", { name: "Check Export" }).click();
  await expect(page.getByRole("status")).toContainText("is large");
  await shot(page, "large");
  await noSideScroll(page);

  await open(page, "admin-forms");
  await page.getByRole("button", { name: "Check Export" }).click();
  await expect(
    page.getByRole("heading", { name: "A form cannot be exported yet" }),
  ).toBeVisible();
  await shot(page, "forms");
  await noSideScroll(page);
  await targetsOk(page);
  expect(attempts).toEqual([]);
});

test("a client: closed, waiting and open; and a team member", async ({
  page,
}) => {
  const attempts = await open(page, "client-closed");
  await shot(page, "client-closed");
  await noSideScroll(page);
  await open(page, "client-waiting");
  await shot(page, "client-waiting");
  await open(page, "client-open");
  await shot(page, "client-open");
  await noSideScroll(page);
  await open(page, "team");
  await shot(page, "team");
  expect(attempts).toEqual([]);
});
