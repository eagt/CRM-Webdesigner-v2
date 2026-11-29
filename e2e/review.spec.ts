import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { createSite, saveSite } from "../src/crm/site-repository";
import type { Database } from "../src/types/database.types";
import {
  E2E_AUTHOR_ID,
  E2E_ORGANISATION_ID,
  E2E_PROJECT_ID,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";
import { blockOtherHosts } from "./support/questionnaire";
import { signInOnce } from "./support/sign-in";

/**
 * Client review (Phase 6) in a real browser, against the real server and the
 * real local database. The client portal (P6.1), then comments, notes, review
 * states, email and the activity feed as those tasks land. No AI and no email
 * service are involved. Everyone is made through the Auth admin API like the
 * app makes accounts, and signs in through the real sign-in page.
 */

const SERVER = "http://localhost:3100";
const CLIENT_EMAIL = "e2e-review-client@e2e.invalid";
const CLIENT_PASSWORD = "e2e-client-password-1";
const CLIENT_STATE = "test-results/e2e-state-review-client.json";
const OTHER_EMAIL = "e2e-review-other@e2e.invalid";
const OTHER_PASSWORD = "e2e-other-password-1";
const OTHER_STATE = "test-results/e2e-state-review-other.json";

test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let service: ReturnType<typeof createClient<Database>>;
let siteId: string;
let secondProjectId: string;

async function makeMember(
  email: string,
  password: string,
  role: "client" | "team",
  projectId: string | null,
): Promise<string> {
  const made = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (made.error) throw made.error;
  const id = made.data.user.id;
  const member = await service.from("memberships").insert({
    organisation_id: E2E_ORGANISATION_ID,
    user_id: id,
    role,
  });
  if (member.error) throw member.error;
  if (projectId) {
    const assigned = await service.from("project_assignments").insert({
      organisation_id: E2E_ORGANISATION_ID,
      project_id: projectId,
      user_id: id,
    });
    if (assigned.error) throw assigned.error;
  }
  return id;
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
    ),
  );
  const site = await createSite(service, {
    organisationId: E2E_ORGANISATION_ID,
    projectId: E2E_PROJECT_ID,
    authorId: E2E_AUTHOR_ID,
    spec,
    changeSummary: "First draft",
  });
  siteId = site.id;
  await saveSite(service, {
    organisationId: E2E_ORGANISATION_ID,
    siteId,
    baseVersion: 1,
    spec: site.current.spec,
    authorId: E2E_AUTHOR_ID,
    changeSummary: "Second pass",
  });
  const second = await service
    .from("projects")
    .insert({ organisation_id: E2E_ORGANISATION_ID, name: "Not the client's" })
    .select("id")
    .single();
  if (second.error) throw second.error;
  secondProjectId = second.data.id;
  await makeMember(CLIENT_EMAIL, CLIENT_PASSWORD, "client", E2E_PROJECT_ID);
  await makeMember(OTHER_EMAIL, OTHER_PASSWORD, "client", null);
  await signInOnce(
    browser,
    SERVER,
    CLIENT_STATE,
    CLIENT_EMAIL,
    CLIENT_PASSWORD,
  );
  await signInOnce(browser, SERVER, OTHER_STATE, OTHER_EMAIL, OTHER_PASSWORD);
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

test.describe("client portal (P6.1)", () => {
  test.use({ storageState: CLIENT_STATE });

  test("a client sees only their project, its preview and its versions, and can change nothing", async ({
    page,
  }) => {
    await blockOtherHosts(page);
    await page.goto("/account");
    await page.getByRole("link", { name: "Projects" }).click();
    await expect(page).toHaveURL(`${SERVER}/projects`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Your projects" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Open E2E project" }),
    ).toBeVisible();
    await expect(page.getByText("Not the client's")).toHaveCount(0);
    expect(await axeViolations(page), "axe on the list").toEqual([]);

    await page.getByRole("link", { name: "Open E2E project" }).click();
    await expect(page).toHaveURL(`${SERVER}/projects/${E2E_PROJECT_ID}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "E2E project" }),
    ).toBeVisible();
    // The real renderer drew the site inside a sandboxed frame.
    const frame = page.frameLocator("iframe");
    await expect(frame.locator("main")).toBeVisible();
    await expect(page.locator("iframe")).toHaveAttribute(
      "sandbox",
      "allow-same-origin",
    );
    // The history, newest first, the latest marked.
    const history = page.getByRole("navigation", {
      name: "Versions of the site",
    });
    await expect(history.getByRole("listitem")).toHaveCount(2);
    await expect(history.getByText("Version 2 (latest)")).toBeVisible();
    await expect(history.getByText("Second pass")).toBeVisible();
    expect(await axeViolations(page), "axe on the project").toEqual([]);

    // An older version is shown on request and says so.
    await history.getByRole("link", { name: "Look at version 1" }).click();
    await expect(page).toHaveURL(
      `${SERVER}/projects/${E2E_PROJECT_ID}?version=1`,
    );
    await expect(page.getByRole("status")).toContainText(
      "looking at version 1",
    );
    await page
      .getByRole("link", { name: "Back to the latest version" })
      .click();
    await expect(page).toHaveURL(`${SERVER}/projects/${E2E_PROJECT_ID}`);

    // Another page of the site, by its link.
    const pages = page.getByRole("navigation", { name: "Pages of the site" });
    await pages.getByRole("link").nth(1).click();
    await expect(page).toHaveURL(/\?page=/);

    // Nothing here writes: the site is still at version 2.
    const versions = await service
      .from("site_versions")
      .select("version")
      .eq("site_id", siteId);
    expect(versions.data?.map((v) => v.version).sort()).toEqual([1, 2]);
  });

  test("a project the client is not on answers like one that does not exist", async ({
    page,
  }) => {
    await blockOtherHosts(page);
    await page.goto(`/projects/${secondProjectId}`);
    const refused = await page.locator("main p[role=alert]").innerText();
    await page.goto("/projects/00000000-0000-4000-8000-0000000000ff");
    expect(await page.locator("main p[role=alert]").innerText()).toBe(refused);
    await expect(page.locator("iframe")).toHaveCount(0);
  });
});

test.describe("a client with no project (P6.1)", () => {
  test.use({ storageState: OTHER_STATE });

  test("sees an empty list and cannot open anyone's project", async ({
    page,
  }) => {
    await blockOtherHosts(page);
    await page.goto("/projects");
    await expect(page.getByText(/no projects yet/i)).toBeVisible();
    expect(await axeViolations(page), "axe on the empty list").toEqual([]);
    await page.goto(`/projects/${E2E_PROJECT_ID}`);
    await expect(page.locator("main p[role=alert]")).toContainText(
      "not available to you",
    );
    await expect(page.locator("iframe")).toHaveCount(0);
  });
});

test("a visitor who is not signed in is sent to sign-in", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto(`/projects/${E2E_PROJECT_ID}`);
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await context.close();
});
