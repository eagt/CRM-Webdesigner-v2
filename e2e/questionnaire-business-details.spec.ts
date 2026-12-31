import { expect, test } from "@playwright/test";
import { siteSpecSchema } from "../src/spec";
import {
  fillBusiness,
  fillBrand,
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
const STATE = "test-results/e2e-state-business-details.json";

test.use({ storageState: STATE });
test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let fakeAi: FakeAi;

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  fakeAi = await startFakeAi("site-content-bakery");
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

test("business details are saved, written and editable", async ({ page }) => {
  await openQuestionnaire(page, "/questionnaire");
  await fillBusiness(page);
  await page.getByLabel(/^Full address/).fill("1 High Street, York");
  await page.getByLabel(/^Opening hours/).fill("Mon–Fri: 9–5");
  await page.getByLabel(/^Facebook/).fill("https://facebook.com/example");
  await page.getByLabel(/^Current website/).fill("https://old.example/");
  await next(page);
  await fillServices(page);
  await next(page);
  await page.getByLabel(/^Who are your customers/).fill("Neighbours");
  await page.getByLabel(/^Book a visit or appointment/).check();
  await next(page);
  await fillTone(page);
  await next(page);
  await fillPages(page);
  await next(page);
  await fillBrand(page);
  await next(page);
  await expect(page.getByText("1 High Street, York")).toBeVisible();
  await page.getByRole("button", { name: "Finish Questionnaire" }).click();
  await page.getByRole("button", { name: "Write My Site" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Your site is written and saved",
  );
  const [{ siteId, versions }] = await readSites(stack);
  const spec = siteSpecSchema.parse(versions.at(-1)!.spec);
  const sections = spec.pages.flatMap((p) => p.sections);
  expect(sections.find((s) => s.type === "contact")?.content).toMatchObject({
    address: "1 High Street, York",
    hours: [{ days: "Mon–Fri", time: "9–5" }],
  });
  expect(spec.navigation.footer).toContainEqual({
    label: "Facebook",
    target: { kind: "external", url: "https://facebook.com/example" },
  });
  expect(JSON.stringify(fakeAi.requests)).not.toContain("old.example");
  await page.goto(`${SERVER}/sites/${siteId}/answers`);
  await expect(page.getByLabel(/^Full address/)).toHaveValue(
    "1 High Street, York",
  );
  await page.getByLabel(/^Full address/).fill("2 High Street, York");
  await page.getByRole("button", { name: /^Review/ }).click();
  await expect(page.getByText("2 High Street, York")).toBeVisible();
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(
    page.getByRole("heading", { name: "Answers saved" }),
  ).toBeFocused();
});
