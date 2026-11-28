import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { createSiteFromAnswers } from "../src/crm/questionnaire-repository";
import { createSite } from "../src/crm/site-repository";
import type { Database } from "../src/types/database.types";
import {
  E2E_AUTHOR_ID,
  E2E_ORGANISATION_ID,
  E2E_PROJECT_ID,
  readSites,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";
import { ANONYMOUS, signInOnce } from "./support/sign-in";
import { blockOtherHosts } from "./support/questionnaire";

/**
 * P4.11: edit the answers of a stored site, in a real browser, against the
 * real server and the real local database. Edit the answers, save, and a new
 * version holds them (only `source` changed); a site from a URL is told it has
 * no answers; a save from a stale version is refused and writes nothing.
 *
 * No AI is called: the screen offers to write again but the test never asks
 * (the organisation's AI settings point at a port nothing listens on, and the
 * test checks that the stored text is unchanged). Shares its organisation
 * with the other specs that write sites, so `playwright.config.ts` runs it after them.
 */

const SERVER = "http://localhost:3100";
const PROJECT = E2E_PROJECT_ID;
const STATE = "test-results/e2e-state-answers.json";

// Every page starts signed in as the seeded administrator (P5.1).
test.use({ storageState: STATE });

test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let siteId: string;
let urlSiteId: string;

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  await seedTestOrganisation(stack, {
    baseUrl: "http://127.0.0.1:9/v1",
    model: "unused",
  });
  await signInOnce(browser, SERVER, STATE);
  const db = createClient<Database>(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const answers: unknown = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/questionnaire/bakery.json"),
      "utf8",
    ),
  );
  siteId = (
    await createSiteFromAnswers(db, {
      organisationId: E2E_ORGANISATION_ID,
      projectId: PROJECT,
      authorId: E2E_AUTHOR_ID,
      answers,
    })
  ).id;
  const spec = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
      "utf8",
    ),
  ) as Record<string, unknown>;
  urlSiteId = (
    await createSite(db, {
      organisationId: E2E_ORGANISATION_ID,
      projectId: PROJECT,
      authorId: E2E_AUTHOR_ID,
      spec: {
        ...spec,
        source: { origin: "url", sourceUrl: "https://example.com/" },
      },
    })
  ).id;
});

test.afterAll(async () => {
  if (stack) await removeTestOrganisation(stack);
});

const url = (id: string) => `${SERVER}/sites/${id}/answers`;

async function toReview(page: import("@playwright/test").Page) {
  for (let i = 0; i < 6; i++) {
    await page.getByRole("button", { name: /^(Next|Review answers)$/ }).click();
  }
}

test("a site from a URL is told it has no answers, with no form", async ({
  page,
}) => {
  const attempts = await blockOtherHosts(page);
  await page.goto(url(urlSiteId));
  await expect(
    page.getByRole("heading", {
      name: "This site has no questionnaire answers",
    }),
  ).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  expect(attempts).toEqual([]);
});

test("edit the answers, save, and a new version holds them", async ({
  page,
}) => {
  await blockOtherHosts(page);
  await page.goto(url(siteId));
  await page.getByLabel("Business name").fill("Fennel & Flour, Reborn");
  await toReview(page);
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(
    page.getByRole("heading", { name: "Answers saved" }),
  ).toBeFocused();
  await expect(page.getByRole("status").first()).toHaveText(
    "Answers saved as version 2.",
  );
  await expect(
    page.getByRole("button", { name: "Write the whole site again" }),
  ).toBeVisible();

  const site = (await readSites(stack)).find((s) => s.siteId === siteId);
  expect(site?.versions.map((v) => v.version)).toEqual([1, 2]);
  const [v1, v2] = site?.versions ?? [];
  expect(v2?.changeSummary).toBe("Updated the questionnaire answers");
  expect(v2?.spec.source).toMatchObject({
    origin: "questionnaire",
    questionnaireAnswers: { business: { name: "Fennel & Flour, Reborn" } },
  });
  // Only the source changed: no AI ran, so the text is exactly as it was.
  expect(v2?.spec.pages).toEqual(v1?.spec.pages);
});

test("a stale save is refused in words and writes nothing", async ({
  page,
  browser,
}) => {
  await blockOtherHosts(page);
  await page.goto(url(siteId)); // opens at version 2
  // Someone else saves first, in another tab.
  const other = await browser.newPage();
  await blockOtherHosts(other);
  await other.goto(url(siteId));
  await other.getByLabel("Business name").fill("Someone else");
  await toReview(other);
  await other.getByRole("button", { name: "Save answers" }).click();
  await expect(
    other.getByRole("heading", { name: "Answers saved" }),
  ).toBeVisible();
  await other.close();

  await page.getByLabel("Business name").fill("Too late");
  await toReview(page);
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(
    page.getByRole("heading", { name: "Someone else saved first" }),
  ).toBeFocused();
  await expect(
    page.getByText("Someone else saved version 3 first."),
  ).toBeVisible();
  const site = (await readSites(stack)).find((s) => s.siteId === siteId);
  expect(site?.versions.map((v) => v.version)).toEqual([1, 2, 3]);
  expect(JSON.stringify(site?.versions.at(-1)?.spec.source)).toContain(
    "Someone else",
  );
});

test("a visitor who is not signed in is sent to sign-in", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: ANONYMOUS,
  });
  const page = await context.newPage();
  await page.goto(`/sites/${siteId}/answers`);
  const location = new URL(page.url());
  expect(location.pathname).toBe("/sign-in");
  expect(location.searchParams.get("next")).toBe(`/sites/${siteId}/answers`);
  await expect(page.getByLabel("Business name")).toHaveCount(0);
  await context.close();
});
