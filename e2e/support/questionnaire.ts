import { expect, type Page } from "@playwright/test";
import { chooseOption } from "./select";

/**
 * Helpers for the questionnaire's end-to-end and screenshot tests: a page with
 * nothing from other hosts, and one function per step that fills it with the
 * answers of the "Fennel & Flour Bakery" fixture
 * (`tests/fixtures/questionnaire/bakery.json`), all but its `logoUrl`, an old
 * answer the form no longer asks for (P3.22).
 */

/** The form without the signed-in frame (a `/dev` preview, P5.1), for the tests of the form itself. */
export const QUESTIONNAIRE_PATH = "/dev/questionnaire";

/** Cut off every request to another host; return the addresses that were tried. */
export async function blockOtherHosts(page: Page): Promise<string[]> {
  const attempts: string[] = [];
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    (route) => {
      attempts.push(route.request().url());
      return route.abort();
    },
  );
  return attempts;
}

export async function openQuestionnaire(
  page: Page,
  path: string = QUESTIONNAIRE_PATH,
): Promise<string[]> {
  const attempts = await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Your Business",
  );
  return attempts;
}

export const next = (page: Page) =>
  page.getByRole("button", { name: /^(Next|Review Answers)$/ }).click();

export async function fillBusiness(page: Page) {
  await page.getByLabel(/^Business name/).fill("Fennel & Flour Bakery");
  await page
    .getByLabel(/^What does the business do/)
    .fill(
      "A family bakery making sourdough, pastries and celebration cakes every morning with locally milled flour.",
    );
  await page.getByLabel(/^Tagline/).fill("Baked before sunrise");
  await page.getByLabel(/^Where are you based/).fill("Bristol");
  await chooseOption(page, /^Site language/, "English (UK)");
  await page.getByLabel(/^Contact email/).fill("hello@fennelandflour.example");
  await page.getByLabel(/^Contact phone/).fill("+44 117 496 0123");
}

export async function fillServices(page: Page) {
  await page.getByLabel(/^Service 1 name/).fill("Daily bread");
  await page
    .getByLabel(/^Service 1 description/)
    .fill("Sourdough, rye and seeded loaves, baked fresh.");
  await page.getByRole("button", { name: "Add a Service" }).click();
  await page.getByLabel(/^Service 2 name/).fill("Celebration cakes");
  await page.getByRole("button", { name: "Add a Service" }).click();
  await page.getByLabel(/^Service 3 name/).fill("Wholesale");
  await page
    .getByLabel(/^Service 3 description/)
    .fill("Bread and pastries for cafés and restaurants.");
}

export async function fillAudience(page: Page) {
  await page
    .getByLabel(/^Who are your customers/)
    .fill(
      "Neighbours who want good bread nearby, and local cafés that need a reliable supplier.",
    );
  await page.getByLabel(/^Come to the premises/).check();
}

export async function fillTone(page: Page) {
  await page.getByLabel(/^Warm/).check();
  await page
    .getByLabel(/^Anything else about the voice/)
    .fill('Say "loaves", not "products".');
}

export async function fillPages(page: Page) {
  for (const name of ["About", "Services", "Contact"]) {
    await page.getByLabel(new RegExp(`^${name}`)).check();
  }
}

/** The proof step is optional: nothing to fill, so the step passes empty (P3.25a). */
export async function fillProof(_page: Page) {}

export async function fillBrand(page: Page) {
  await page.getByLabel(/^Brand colour/).fill("#b45309");
  await page.getByLabel(/^Classic/).check();
  await page.getByLabel(/^A font you would like/).fill("Playfair Display");
}

/** The steps in order, with what fills each. */
export const STEP_FILLERS = [
  { id: "business", heading: "Your Business", fill: fillBusiness },
  { id: "services", heading: "Services", fill: fillServices },
  { id: "audience", heading: "Audience", fill: fillAudience },
  { id: "tone", heading: "Tone of Voice", fill: fillTone },
  { id: "pages", heading: "Pages", fill: fillPages },
  { id: "proof", heading: "Proof and Photos", fill: fillProof },
  { id: "brand", heading: "Brand Style", fill: fillBrand },
] as const;
