import { expect, test } from "@playwright/test";
import { siteSpecSchema } from "../src/spec";
import {
  fillBrand,
  fillBusiness,
  fillPages,
  fillServices,
  fillTone,
  next,
  openQuestionnaire,
} from "./support/questionnaire";
import {
  readSites,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  startFakeAi,
  type FakeAi,
  type LocalStack,
} from "./support/e2e-stack";
import { signInOnce } from "./support/sign-in";

const SERVER = "http://localhost:3100";
const STATE = "test-results/e2e-state-proof.json";

test.use({ storageState: STATE });
test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let fakeAi: FakeAi;

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  fakeAi = await startFakeAi("site-content-bakery-reviews");
  await seedTestOrganisation(stack, {
    baseUrl: fakeAi.baseUrl,
    model: "e2e-recorded",
  });
  await signInOnce(browser, SERVER, STATE);
});

test.afterAll(async () => {
  await fakeAi?.close();
  if (stack) await removeTestOrganisation(stack);
});

const latest = async () => {
  const [{ versions }] = await readSites(stack);
  return siteSpecSchema.parse(versions.at(-1)!.spec);
};
const testimonials = (spec: Awaited<ReturnType<typeof latest>>) =>
  spec.pages
    .flatMap((p) => p.sections)
    .filter((s) => s.type === "testimonials");

test("reviews go into the site word for word and the AI never sees them", async ({
  page,
}) => {
  await openQuestionnaire(page, "/questionnaire");
  await fillBusiness(page);
  await next(page);
  await fillServices(page);
  await next(page);
  await page.getByLabel(/^Who are your customers/).fill("Neighbours");
  await page.getByLabel(/^Come to the premises/).check();
  await next(page);
  await fillTone(page);
  await next(page);
  await fillPages(page);
  await next(page);

  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Proof and Photos",
  );
  await page.getByLabel(/^What makes you different/).fill("We mill our flour.");
  await page.getByLabel(/^Years trading/).fill("12");
  await page.getByRole("button", { name: "Add a Review" }).click();
  await page
    .getByLabel(/^Review 1 quote/)
    .fill("The best sourdough in Bristol.");
  await page.getByLabel(/^Review 1 name/).fill("Sam Lee");
  await page.getByLabel(/^Review 1 role/).fill("Regular customer");
  // Without the confirmation the step stops, with a message.
  await next(page);
  await expect(page.locator("#q-proof-reviewsAgreed-error")).toBeVisible();
  await page.getByLabel(/^Each of these customers agreed/).check();
  await next(page);
  await fillBrand(page);
  await next(page);
  await page.getByRole("button", { name: "Finish Questionnaire" }).click();
  await page.getByRole("button", { name: "Write My Site" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Your site is written and saved",
  );

  const spec = await latest();
  const [section] = testimonials(spec);
  expect(section?.content).toMatchObject({
    items: [
      {
        quote: "The best sourdough in Bristol.",
        author: "Sam Lee",
        role: "Regular customer",
      },
    ],
  });
  const sent = JSON.stringify(fakeAi.requests);
  expect(sent).not.toContain("best sourdough");
  expect(sent).not.toContain("Sam Lee");
  expect(sent).toContain("We mill our flour.");
});

test("Update Customer Reviews changes the reviews with no AI call", async ({
  page,
}) => {
  const [{ siteId }] = await readSites(stack);
  await page.goto(`${SERVER}/sites/${siteId}/answers`);
  // The server draws the saved answers before the page's scripts load: wait.
  await page.waitForLoadState("networkidle");
  for (let i = 0; i < 5; i++) await next(page);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Proof and Photos",
  );
  await expect(page.getByLabel(/^Review 1 quote/)).toHaveValue(
    "The best sourdough in Bristol.",
  );
  await page
    .getByLabel(/^Review 1 quote/)
    .fill("The best sourdough in the West Country.");
  await expect(page.getByLabel(/^Review 1 quote/)).toHaveValue(
    "The best sourdough in the West Country.",
  );
  await next(page);
  await next(page);
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(
    page.getByRole("heading", { name: "Answers saved" }),
  ).toBeFocused();

  const before = fakeAi.requests.length;
  await page.getByRole("button", { name: "Update Customer Reviews" }).click();
  await expect(
    page.getByRole("heading", { name: "The customer reviews are up to date" }),
  ).toBeFocused();
  expect(fakeAi.requests).toHaveLength(before);
  const [section] = testimonials(await latest());
  expect(section?.content).toMatchObject({
    items: [{ quote: "The best sourdough in the West Country." }],
  });
});
