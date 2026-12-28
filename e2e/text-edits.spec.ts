import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { createSite } from "../src/crm/site-repository";
import type { Database } from "../src/types/database.types";
import {
  E2E_AUTHOR_ID,
  E2E_COMPANY_ID,
  E2E_ORGANISATION_ID,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";
import { signInOnce } from "./support/sign-in";

/**
 * Client text edits (P11.5) in a real browser: the administrator turns the
 * setting on; a client of the company changes the words of a heading and the
 * change waits as a pending change; nothing changes on the site; the
 * administrator reads it. Before the switch the client has no link and the
 * screen says it is off.
 *
 * P11.6: the administrator approves the change, and a new version holds the
 * words; a second change is rejected with a note, and the client reads it.
 */

const SERVER = "http://localhost:3100";
const ADMIN_STATE = "test-results/e2e-state-text-admin.json";
const CLIENT_EMAIL = "e2e-text-client@e2e.invalid";
const CLIENT_PASSWORD = "e2e-client-password-1";
const CLIENT_STATE = "test-results/e2e-state-text-client.json";
const TEXT_URL = `/companies/${E2E_COMPANY_ID}/text`;

test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let service: SupabaseClient<Database>;
let siteId: string;

/** The newest version of the site: its number and the hero's words. */
async function newest(): Promise<{
  version: number;
  heading: string;
  subheading: string;
}> {
  const row = await service
    .from("site_versions")
    .select("version, spec")
    .eq("site_id", siteId)
    .order("version", { ascending: false })
    .limit(1)
    .single();
  if (row.error) throw row.error;
  const spec = row.data.spec as {
    pages: { sections: { content: Record<string, string> }[] }[];
  };
  const hero = spec.pages[0]!.sections[0]!.content;
  return {
    version: row.data.version,
    heading: hero.heading!,
    subheading: hero.subheading!,
  };
}

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  await seedTestOrganisation(stack, {
    baseUrl: "http://127.0.0.1:9/v1",
    model: "unused",
  });
  service = createClient<Database>(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const spec: unknown = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
      "utf8",
    ).replaceAll("https://assets.studio-north.example/", "/media/"),
  );
  const created = await createSite(service, {
    organisationId: E2E_ORGANISATION_ID,
    companyId: E2E_COMPANY_ID,
    authorId: E2E_AUTHOR_ID,
    spec,
    changeSummary: "First draft",
  });
  siteId = created.id;
  const made = await service.auth.admin.createUser({
    email: CLIENT_EMAIL,
    password: CLIENT_PASSWORD,
    email_confirm: true,
  });
  if (made.error) throw made.error;
  const id = made.data.user.id;
  const member = await service.from("memberships").insert({
    organisation_id: E2E_ORGANISATION_ID,
    user_id: id,
    role: "client",
  });
  if (member.error) throw member.error;
  const assigned = await service.from("company_assignments").insert({
    organisation_id: E2E_ORGANISATION_ID,
    company_id: E2E_COMPANY_ID,
    user_id: id,
  });
  if (assigned.error) throw assigned.error;
  await signInOnce(browser, SERVER, ADMIN_STATE);
  await signInOnce(
    browser,
    SERVER,
    CLIENT_STATE,
    CLIENT_EMAIL,
    CLIENT_PASSWORD,
  );
});

test.afterAll(async () => {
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
    return results.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target.join(" ")),
    }));
  });
}

test.describe("before the company opts in", () => {
  test.use({ storageState: CLIENT_STATE });

  test("the client has no link and the screen says it is off", async ({
    page,
  }) => {
    await page.goto(`/companies/${E2E_COMPANY_ID}`);
    await expect(page.getByRole("link", { name: "Text Edits" })).toHaveCount(0);
    await page.goto(TEXT_URL);
    await expect(
      page.getByRole("heading", { level: 1, name: "Text Edits" }),
    ).toBeVisible();
    await expect(
      page.getByText(/not turned on for this company/),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Send Edit" })).toHaveCount(
      0,
    );
  });
});

test.describe("the administrator", () => {
  test.use({ storageState: ADMIN_STATE });

  test("turns client text edits on", async ({ page }) => {
    await page.goto(`/companies/${E2E_COMPANY_ID}`);
    await page.getByRole("link", { name: "Text Edits" }).click();
    await expect(page).toHaveURL(`${SERVER}${TEXT_URL}`);
    await expect(
      page.getByText(/Clients of this company cannot change the words/),
    ).toBeVisible();
    expect(await axeViolations(page), "axe, switch off").toEqual([]);
    await page.getByRole("button", { name: "Allow Client Text Edits" }).click();
    await expect(
      page.getByRole("button", { name: "Stop Client Text Edits" }),
    ).toBeVisible();
    await expect(
      page.getByText(/Clients of this company can send changes/),
    ).toBeVisible();
  });
});

test.describe("the client", () => {
  test.use({ storageState: CLIENT_STATE });

  test("sees the link, sends new words and sees them wait", async ({
    page,
  }) => {
    await page.goto(`/companies/${E2E_COMPANY_ID}`);
    await page.getByRole("link", { name: "Text Edits" }).click();
    await expect(page).toHaveURL(`${SERVER}${TEXT_URL}`);
    // The first text of the first page is the hero's heading.
    const row = page.locator("[data-text-edit]").first();
    const heading = row.getByRole("textbox", { name: "Heading" });
    await expect(heading).toHaveValue("Design that gets remembered");
    await expect(row.getByRole("button", { name: "Send Edit" })).toBeDisabled();
    await heading.fill("Design that people remember");
    await row.getByRole("button", { name: "Send Edit" }).click();
    await expect(
      page.getByText("Sent. A team member will check it before it goes live."),
    ).toBeVisible();
    await expect(
      page.getByText("Waiting for approval: Design that people remember"),
    ).toBeVisible();
    expect(await axeViolations(page), "axe, client screen").toEqual([]);
  });

  test("cannot change what is not words: the screen has no box for a link or an email", async ({
    page,
  }) => {
    await page.goto(TEXT_URL);
    await expect(page.getByLabel(/^Email$/)).toHaveCount(0);
    await expect(page.getByLabel(/^Phone$/)).toHaveCount(0);
  });
});

test.describe("the administrator decides", () => {
  test.use({ storageState: ADMIN_STATE });

  test("reads the change in the queue, and the site still has the old words", async ({
    page,
  }) => {
    await page.goto(TEXT_URL);
    const item = page.getByRole("article", { name: "Home › Heading" });
    await expect(item.getByText("Design that gets remembered")).toBeVisible();
    await expect(item.getByText("Design that people remember")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send Edit" })).toHaveCount(
      0,
    );
    expect(await axeViolations(page), "axe, queue").toEqual([]);
    const live = await newest();
    expect(live.version).toBe(1);
    expect(live.heading).toBe("Design that gets remembered");
  });

  test("approves it: a new version holds the words", async ({ page }) => {
    await page.goto(TEXT_URL);
    const item = page.getByRole("article", { name: "Home › Heading" });
    await item.getByRole("button", { name: "Approve" }).click();
    await expect(
      page.getByText("No changes are waiting for approval."),
    ).toBeVisible();
    const table = page.getByRole("table");
    await expect(table.getByText("Approved")).toBeVisible();
    const live = await newest();
    expect(live.version).toBe(2);
    expect(live.heading).toBe("Design that people remember");
    expect(await axeViolations(page), "axe, after approving").toEqual([]);
  });
});

test.describe("a second change", () => {
  test("the client sends it", async ({ browser }) => {
    const context = await browser.newContext({ storageState: CLIENT_STATE });
    const page = await context.newPage();
    await page.goto(`${SERVER}${TEXT_URL}`);
    const row = page.locator("[data-text-edit]", {
      has: page.getByRole("textbox", { name: "Subheading" }),
    });
    const box = row.getByRole("textbox", { name: "Subheading" });
    await box.fill("Words the team will not take");
    await row.getByRole("button", { name: "Send Edit" }).click();
    await expect(
      page.getByText("Sent. A team member will check it before it goes live."),
    ).toBeVisible();
    await context.close();
  });

  test("the administrator rejects it with a note, and the site does not change", async ({
    browser,
  }) => {
    const context = await browser.newContext({ storageState: ADMIN_STATE });
    const page = await context.newPage();
    await page.goto(`${SERVER}${TEXT_URL}`);
    const item = page.getByRole("article", { name: "Home › Subheading" });
    await item.getByRole("button", { name: "Reject" }).click();
    await expect(
      item.getByRole("button", { name: "Send Rejection" }),
    ).toBeDisabled();
    await item
      .getByRole("textbox", { name: "Note to the client" })
      .fill("Please keep our subheading.");
    expect(await axeViolations(page), "axe, rejecting").toEqual([]);
    await item.getByRole("button", { name: "Send Rejection" }).click();
    await expect(
      page.getByText("No changes are waiting for approval."),
    ).toBeVisible();
    expect((await newest()).version).toBe(2);
    await context.close();
  });

  test("the client reads the note", async ({ browser }) => {
    const context = await browser.newContext({ storageState: CLIENT_STATE });
    const page = await context.newPage();
    await page.goto(`${SERVER}${TEXT_URL}`);
    const table = page.getByRole("table");
    await expect(table.getByText("Not approved")).toBeVisible();
    await expect(table.getByText("Please keep our subheading.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
    expect(await axeViolations(page), "axe, client sees the note").toEqual([]);
    await context.close();
  });
});
