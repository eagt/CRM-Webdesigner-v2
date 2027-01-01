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
  // The proof step is optional and stays empty here.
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
  // Wait for the page's scripts before typing: see the second test.
  await page.waitForLoadState("networkidle");
  await expect(page.getByLabel(/^Full address/)).toHaveValue(
    "1 High Street, York",
  );
  await page.getByLabel(/^Full address/).fill("2 High Street, York");
  await expect(page.getByLabel(/^Full address/)).toHaveValue(
    "2 High Street, York",
  );
  await page.getByRole("button", { name: /^Review/ }).click();
  await expect(page.getByText("2 High Street, York")).toBeVisible();
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(
    page.getByRole("heading", { name: "Answers saved" }),
  ).toBeFocused();
});

test("a changed answer reaches only the section or the footer that is updated, with no whole-site rewrite", async ({
  page,
}) => {
  const NEW_FB = "https://facebook.com/new-page";
  const [{ siteId }] = await readSites(stack);
  await page.goto(`${SERVER}/sites/${siteId}/answers`);
  // The server draws the saved answers into the form before the page's scripts
  // have loaded. Typing at that moment is overwritten when they do (the deploy
  // run showed "3 High Street, York2 High Street, York"), so wait for the page
  // to go quiet first, then check the saved answers and what was typed.
  await page.waitForLoadState("networkidle");
  await expect(page.getByLabel(/^Full address/)).toHaveValue(
    "2 High Street, York",
  );
  await page.getByLabel(/^Full address/).fill("3 High Street, York");
  await expect(page.getByLabel(/^Full address/)).toHaveValue(
    "3 High Street, York",
  );
  await page.getByLabel(/^Facebook/).fill(NEW_FB);
  await page.getByRole("button", { name: /^Review/ }).click();
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(
    page.getByRole("heading", { name: "Answers saved" }),
  ).toBeFocused();
  const latest = async () => {
    const [{ versions }] = await readSites(stack);
    return siteSpecSchema.parse(versions.at(-1)!.spec);
  };
  const saved = await latest();

  // The contact section is written again: the new address, and the AI never sees it.
  fakeAi.use("section-contact");
  const before = fakeAi.requests.length;
  await page
    .getByRole("button", {
      name: "Write Again: contact section on the Contact page",
    })
    .click();
  await expect(
    page.getByRole("heading", { name: "The section was written again" }),
  ).toBeFocused();
  const afterSection = await latest();
  const contact = afterSection.pages
    .flatMap((p) => p.sections)
    .find((s) => s.type === "contact");
  expect(contact?.content).toMatchObject({ address: "3 High Street, York" });
  expect(fakeAi.requests).toHaveLength(before + 1);
  expect(JSON.stringify(fakeAi.requests.at(-1))).not.toContain("3 High Street");
  // The footer links have not moved yet: that is its own action.
  expect(afterSection.navigation).toEqual(saved.navigation);

  // The footer links follow the answers, with no AI call.
  await page.getByRole("button", { name: "Update Footer Links" }).click();
  await expect(
    page.getByRole("heading", { name: "The footer links are up to date" }),
  ).toBeFocused();
  expect(fakeAi.requests).toHaveLength(before + 1);
  const afterFooter = await latest();
  expect(afterFooter.navigation.footer).toContainEqual({
    label: "Facebook",
    target: { kind: "external", url: NEW_FB },
  });
  expect(JSON.stringify(afterFooter.navigation.footer)).not.toContain(
    "facebook.com/example",
  );
});
