import { expect, test, type Page } from "@playwright/test";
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

/**
 * P3.24: the booking link, the whole path in a real browser. Fill in the
 * questionnaire with "Book a visit" first and a link, write the site, and the
 * hero and the call to action open the link; the AI never saw it. Then Edit
 * Answers changes the link and the whole-site rewrite carries it to both
 * buttons; removing it leads them back to the contact page. Real server and
 * database; the AI is the recorded fixture. Shares the seeded organisation
 * with the other specs that write sites, so it runs after them.
 */

const SERVER = "http://localhost:3100";
const STATE = "test-results/e2e-state-questionnaire-link.json";
const LINK = "https://book.example/visit";
const NEW_LINK = "https://book.example/new-place";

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

type Spec = {
  source: { buttonLink?: string };
  pages: {
    slug: string;
    sections: {
      type: string;
      content: { primaryButton?: { target: unknown } };
    }[];
  }[];
};

/** The target of the first hero and call-to-action button of the latest version. */
async function targets(): Promise<{ hero: unknown; cta: unknown; spec: Spec }> {
  const [{ versions }] = await readSites(stack);
  const spec = versions.at(-1)!.spec as unknown as Spec;
  const sections = spec.pages.flatMap((p) => p.sections);
  const button = (type: string) =>
    sections.find((s) => s.type === type)?.content.primaryButton?.target;
  return { hero: button("hero"), cta: button("cta"), spec };
}

async function saveEditedLink(page: Page, link: string) {
  await page.goto(
    `${SERVER}/sites/${(await readSites(stack))[0].siteId}/answers`,
  );
  await page.getByRole("button", { name: /Audience/ }).click();
  await page.getByLabel(/^Booking link/).fill(link);
  await page.getByRole("button", { name: /^Review/ }).click();
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(
    page.getByRole("heading", { name: "Answers saved" }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Write the Whole Site Again" })
    .click();
  await page.getByRole("button", { name: "Yes, Write It Again" }).click();
  await expect(
    page.getByRole("heading", { name: "The whole site was written again" }),
  ).toBeFocused();
}

test("the main button opens the booking link, and the AI never sees it", async ({
  page,
}) => {
  await openQuestionnaire(page, "/questionnaire");
  await fillBusiness(page);
  await next(page);
  await fillServices(page);
  await next(page);
  await page.getByLabel(/^Who are your customers/).fill("Neighbours");
  await page.getByLabel(/^Book a visit or appointment/).check();
  await page.getByLabel(/^Booking link/).fill(LINK);
  await next(page);
  await fillTone(page);
  await next(page);
  await fillPages(page);
  await next(page);
  // The proof step is optional and stays empty here.
  await next(page);
  await fillBrand(page);
  await next(page);
  await expect(page.getByText(LINK)).toBeVisible();
  await page.getByRole("button", { name: "Finish Questionnaire" }).click();
  await page.getByRole("button", { name: "Write My Site" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Your site is written and saved",
  );

  const { hero, cta, spec } = await targets();
  expect(hero).toEqual({ kind: "external", url: LINK });
  expect(cta).toEqual({ kind: "external", url: LINK });
  expect(spec.source.buttonLink).toBe(LINK);
  expect(fakeAi.requests).toHaveLength(1);
  expect(JSON.stringify(fakeAi.requests[0])).not.toContain("book.example");
});

test("a link changed in Edit Answers reaches both buttons at the next whole-site rewrite", async ({
  page,
}) => {
  await saveEditedLink(page, NEW_LINK);
  const { hero, cta, spec } = await targets();
  expect(hero).toEqual({ kind: "external", url: NEW_LINK });
  expect(cta).toEqual({ kind: "external", url: NEW_LINK });
  expect(spec.source.buttonLink).toBe(NEW_LINK);
  expect(JSON.stringify(fakeAi.requests.at(-1))).not.toContain("book.example");
});

test("a link removed leads both buttons back to the contact page", async ({
  page,
}) => {
  await saveEditedLink(page, "");
  const { hero, cta, spec } = await targets();
  expect(hero).toEqual({ kind: "page", pageId: "page_contact" });
  expect(cta).toEqual({ kind: "page", pageId: "page_contact" });
  expect(spec.source).not.toHaveProperty("buttonLink");
});
