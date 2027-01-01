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
  for (let i = 0; i < 7; i++) {
    await page.getByRole("button", { name: /^(Next|Review Answers)$/ }).click();
  }
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(
    page.getByRole("heading", { name: "Saving is not available here" }),
  ).toBeVisible();
  await shot(page, "unavailable");
});

// P3.25b: the photos on the Proof and Photos step: two saved photos (drawn by
// the test), their problems, and an upload the server refuses.
const PHOTO = (colour: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${colour}"/></svg>`;

async function openPhotos(page: Page) {
  await page.route("**/dev-photos/*.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: PHOTO(
        route.request().url().includes("/1.") ? "#0f766e" : "#b45309",
      ),
    }),
  );
  const attempts = await open(page, "with-photos");
  await page.getByRole("button", { name: /Proof and Photos/ }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Proof and Photos" }),
  ).toBeVisible();
  await expect(page.getByLabel("Photo 2 description")).toBeVisible();
  return attempts;
}

test("photos on the proof step", async ({ page }) => {
  const attempts = await openPhotos(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "photos");
  // A photo with no description stops the step.
  await page.getByLabel("Photo 1 description").fill("");
  await page.getByRole("button", { name: /^(Next|Review Answers)$/ }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "to fix" }),
  ).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "photos-errors");
  expect(attempts).toEqual([]);
});

test("an upload the server refuses says so", async ({ page }) => {
  const attempts = await openPhotos(page);
  await page.getByLabel("Photo file").setInputFiles({
    name: "front.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await expect(
    page.getByText("The photo could not be uploaded. Try again."),
  ).toBeVisible();
  await shot(page, "photos-upload-failed");
  expect(attempts).toEqual([]);
});
