import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { applyContent, generatedContentSchema, planContent } from "../src/ai";
import { createSiteFromAnswers } from "../src/crm/questionnaire-repository";
import { saveSite } from "../src/crm/site-repository";
import { questionnaireAnswersSchema, siteSpecSchema } from "../src/spec";
import type { Database } from "../src/types/database.types";
import {
  E2E_AUTHOR_ID,
  E2E_ORGANISATION_ID,
  E2E_PROJECT_ID,
  readSites,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  startFakeAi,
  type FakeAi,
  type LocalStack,
} from "./support/e2e-stack";
import { signInOnce } from "./support/sign-in";
import { blockOtherHosts } from "./support/questionnaire";

/**
 * P4.12: edit the answers of a stored site, write the whole site again, and
 * the team's work is still there. Real browser, real server, real local
 * database; the AI is the fake service of the other actor specs (the recorded
 * fixture), so no real AI is called, and the test counts the requests it got.
 *
 * The stored site is made the way the team makes one: written by the AI, then
 * a picture on the top banner, the about section hidden, and a services
 * section added by hand. Shares its organisation with the other
 * specs that write sites, so `playwright.config.ts` runs it after them.
 */

const SERVER = "http://localhost:3100";
const PROJECT = E2E_PROJECT_ID;
const STATE = "test-results/e2e-state-keepwork.json";

// Every page starts signed in as the seeded administrator (P5.1).
test.use({ storageState: STATE });

let stack: LocalStack;
let fakeAi: FakeAi;
let siteId: string;

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  fakeAi = await startFakeAi("site-content-bakery");
  await seedTestOrganisation(stack, {
    baseUrl: fakeAi.baseUrl,
    model: "e2e-recorded",
  });
  await signInOnce(browser, SERVER, STATE);
  const db = createClient<Database>(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const answers = questionnaireAnswersSchema.parse(
    JSON.parse(
      readFileSync(
        join(process.cwd(), "tests/fixtures/questionnaire/bakery.json"),
        "utf8",
      ),
    ),
  );
  const site = await createSiteFromAnswers(db, {
    organisationId: E2E_ORGANISATION_ID,
    projectId: PROJECT,
    authorId: E2E_AUTHOR_ID,
    answers,
  });
  siteId = site.id;

  // Version 2: the recorded text, with the team's work on it.
  const plan = planContent(answers);
  const recorded = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/claude/site-content-bakery.json"),
      "utf8",
    ),
  ) as { response: { toolUses: { input: unknown }[] } };
  const content = generatedContentSchema(plan, answers).parse(
    recorded.response.toolUses[0]?.input,
  );
  const spec = structuredClone(
    applyContent(site.current.spec, answers, { content, plan }).spec,
  );
  spec.mediaLibrary = [
    {
      id: "img_shop",
      kind: "image",
      url: "/media/shop.jpg",
      alt: "The shop front",
      width: 800,
      height: 600,
    },
  ];
  const home = spec.pages.find((p) => p.slug === "")!;
  const hero = home.sections.find((s) => s.type === "hero")!;
  hero.media = ["img_shop"];
  if (hero.type === "hero") hero.content.visual = "img_shop";
  spec.pages
    .find((p) => p.slug === "about")!
    .sections.find((s) => s.type === "about")!.visible = false;
  home.sections.splice(1, 0, {
    id: "services-1",
    type: "services",
    variant: "grid",
    content: {
      heading: "Our own list",
      items: [{ title: "Sourdough", description: "Written by the team" }],
    },
    media: [],
    visible: true,
  });
  await saveSite(db, {
    organisationId: E2E_ORGANISATION_ID,
    siteId,
    baseVersion: site.current.version,
    authorId: E2E_AUTHOR_ID,
    spec: siteSpecSchema.parse(spec),
    changeSummary: "Team's work",
  });
});

test.afterAll(async () => {
  await fakeAi?.close();
  if (stack) await removeTestOrganisation(stack);
});

async function axeViolations(page: Page) {
  await page.addScriptTag({ path: require.resolve("axe-core") });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import("axe-core") }).axe;
    const results = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
    });
    return results.violations.map((v) => v.id);
  });
}

test("edit the answers, write again: the team's work is still there", async ({
  page,
}) => {
  await blockOtherHosts(page);
  await page.goto(`${SERVER}/sites/${siteId}/answers`);
  await page.getByLabel("Business name").fill("Fennel & Flour, Reborn");
  for (let i = 0; i < 6; i++) {
    await page.getByRole("button", { name: /^(Next|Review Answers)$/ }).click();
  }
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(
    page.getByRole("heading", { name: "Answers saved" }),
  ).toBeFocused();
  // Saving the answers asked the AI for nothing.
  expect(fakeAi.requests).toHaveLength(0);
  await expect(
    page.getByText(/keeps your team's own work where the new site/),
  ).toBeVisible();

  // The question names what goes and what stays, from this very site.
  await page
    .getByRole("button", { name: "Write the Whole Site Again" })
    .click();
  const group = page.getByRole("group", {
    name: "Write the whole site again?",
  });
  await expect(group.getByRole("heading", { level: 3 })).toBeFocused();
  const replaced = group.getByRole("region", { name: "Will be replaced" });
  const kept = group.getByRole("region", { name: "Will be kept" });
  await expect(replaced).toContainText(
    "The text of the top banner, questions, call to action and footer on the Home page",
  );
  await expect(kept).toContainText(
    "The 1 picture in the top banner section on the Home page",
  );
  await expect(kept).toContainText(
    "The about section on the About page stays hidden",
  );
  await expect(kept).toContainText(
    "The services section your team added on the Home page",
  );
  expect(await axeViolations(page)).toEqual([]);
  expect(fakeAi.requests).toHaveLength(0);

  await group.getByRole("button", { name: "Yes, Write It Again" }).click();
  await expect(
    page.getByRole("heading", { name: "The whole site was written again" }),
  ).toBeFocused();
  expect(fakeAi.requests).toHaveLength(1);

  // What was saved: version 4, with the new text and the team's work.
  const stored = (await readSites(stack)).find((s) => s.siteId === siteId);
  expect(stored?.versions.map((v) => v.version)).toEqual([1, 2, 3, 4]);
  const spec = stored!.versions.at(-1)!.spec as unknown as ReturnType<
    typeof siteSpecSchema.parse
  >;
  expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  const homeSections = spec.pages.find((p) => p.slug === "")!.sections;
  expect(homeSections.map((s) => s.id)).toEqual([
    "sec_home_hero",
    "services-1",
    // The FAQ and the CTA the AI writes on home (P8.6a).
    "sec_home_faq",
    "sec_home_cta",
    "sec_home_footer",
  ]);
  const hero = homeSections[0]!;
  expect(hero.media).toEqual(["img_shop"]);
  expect(hero.type === "hero" && hero.content.visual).toBe("img_shop");
  const about = spec.pages
    .find((p) => p.slug === "about")!
    .sections.find((s) => s.type === "about")!;
  expect(about.visible).toBe(false);
  // The new answers reached the text (the footer is written from them).
  const footer = homeSections.at(-1)!;
  expect(footer.type === "footer" && footer.content.copyright).toContain(
    "Fennel & Flour, Reborn",
  );
  expect(spec.mediaLibrary.map((m) => m.id)).toEqual(["img_shop"]);
});
