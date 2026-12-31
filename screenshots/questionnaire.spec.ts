import { expect, test, type Page } from "@playwright/test";
import {
  next,
  openQuestionnaire,
  STEP_FILLERS,
} from "../e2e/support/questionnaire";

/**
 * P3.1: every step of the questionnaire at every width (one Playwright project
 * each, `screenshots/widths.ts`), filled with the bakery answers
 * (`tests/fixtures/questionnaire/bakery.json`), plus the review, the first step
 * with its error summary, the brand step with a colour and a font warning, and
 * the completion page.
 *
 * Stable by construction (see docs/testing.md, "Section screenshots"): our own
 * production build, every request to another host refused (the CRM loads no
 * fonts or images), the system font stack the CSS names, reduced motion on and
 * animations off. The colour input's native picker is not drawn by the page, so
 * it is masked: its pixels belong to the browser.
 */

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`questionnaire-${name}.png`, {
    fullPage: true,
    mask: [page.locator('input[type="color"]')],
  });

test("every step, the review and the completion page", async ({ page }) => {
  const attempts = await openQuestionnaire(page);

  // The first step, empty, then with its problems.
  await shot(page, "business-empty");
  await next(page);
  await expect(
    page.getByRole("alert").filter({ hasText: "to fix" }),
  ).toBeVisible();
  await shot(page, "business-errors");

  // Every step filled in.
  for (const step of STEP_FILLERS) {
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      step.heading,
    );
    await step.fill(page);
    if (step.id === "brand") {
      await expect(page.locator('[data-feedback="curated"]')).toBeVisible();
    }
    // Put the page back at the top: a focused field may have scrolled it.
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, step.id);
    if (step.id === "brand") {
      // The same step with the colour and font messages that need attention.
      await page.getByLabel(/^Brand colour/).fill("#ffeb3b");
      await page.getByLabel(/^A font you would like/).fill("Papyrus");
      await expect(page.locator('[data-feedback="adjusted"]')).toBeVisible();
      await expect(page.locator('[data-feedback="unlisted"]')).toBeVisible();
      await shot(page, "brand-warnings");
      await page.getByLabel(/^Brand colour/).fill("#b45309");
      await page.getByLabel(/^A font you would like/).fill("Playfair Display");
    }
    await next(page);
  }

  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Review");
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "review");

  await page.getByRole("button", { name: "Finish Questionnaire" }).click();
  await expect(
    page.getByRole("heading", { name: "Your answers are complete" }),
  ).toBeVisible();
  await shot(page, "done");

  expect(attempts).toEqual([]);
});

// P3.24: the audience step with both links, and the review step that lists them.
test("the booking and shop links, on the audience and review steps", async ({
  page,
}) => {
  const attempts = await openQuestionnaire(page);
  for (const step of STEP_FILLERS) {
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      step.heading,
    );
    await step.fill(page);
    if (step.id === "audience") {
      await page.getByLabel(/^Book a visit or appointment/).check();
      await page.getByLabel(/^Buy something/).check();
      await page.getByLabel(/^Booking link/).fill("https://book.example/visit");
      await page.getByLabel(/^Shop link/).fill("https://shop.example/");
      await page.getByLabel(/^Shop link/).blur();
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, "audience-links");
    }
    await next(page);
  }
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Review");
  await expect(page.getByText("https://shop.example/")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "review-links");
  expect(attempts).toEqual([]);
});

test("business details on the business and review steps", async ({ page }) => {
  const attempts = await openQuestionnaire(page);
  for (const step of STEP_FILLERS) {
    await step.fill(page);
    if (step.id === "business") {
      await page.getByLabel(/^Full address/).fill("1 High Street, York");
      await page.getByLabel(/^Opening hours/).fill("Mon–Fri: 9–5");
      await page.getByLabel(/^Facebook/).fill("https://facebook.com/example");
      await page.getByLabel(/^Current website/).fill("https://example.com");
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, "business-details");
    }
    await next(page);
  }
  await expect(page.getByText("1 High Street, York")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "review-business-details");
  expect(attempts).toEqual([]);
});
