import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { createSite } from "../src/crm/site-repository";
import type { Database } from "../src/types/database.types";
import {
  readUsage,
  E2E_AUTHOR_ID,
  E2E_ORGANISATION_ID,
  E2E_COMPANY_ID,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";
import { chooseOption } from "./support/select";
import { ANONYMOUS, signInOnce } from "./support/sign-in";
import { STEP_FILLERS, blockOtherHosts, next } from "./support/questionnaire";
import { SCREENSHOT_WIDTHS } from "../screenshots/widths";

/**
 * P5.6: the admin screens in a real browser, against the real server and the
 * real local database: the people list, one person's role and access, the AI
 * service, and what a team member sees of it all (nothing). No AI and no email
 * are involved. The administrator is the seeded one (`./support/e2e-stack.ts`);
 * a team member is made through the Auth admin API like the app makes accounts.
 */

const SERVER = "http://localhost:3100";
const STATE = "test-results/e2e-state-admin.json";
const TEAM_STATE = "test-results/e2e-state-admin-team.json";
const TEAM_EMAIL = "e2e-team@e2e.invalid";
const TEAM_PASSWORD = "e2e-team-password-1";

test.use({ storageState: STATE });
test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let teamId: string;
let siteId: string;
let service: ReturnType<typeof createClient<Database>>;

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  await seedTestOrganisation(stack, {
    baseUrl: "http://127.0.0.1:9/v1",
    model: "unused",
  });
  service = createClient<Database>(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const made = await service.auth.admin.createUser({
    email: TEAM_EMAIL,
    password: TEAM_PASSWORD,
    email_confirm: true,
  });
  if (made.error) throw made.error;
  teamId = made.data.user.id;
  const { error } = await service.from("memberships").insert({
    organisation_id: E2E_ORGANISATION_ID,
    user_id: teamId,
    role: "team",
  });
  if (error) throw error;
  const spec: unknown = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
      "utf8",
    ),
  );
  const site = await createSite(service, {
    organisationId: E2E_ORGANISATION_ID,
    companyId: E2E_COMPANY_ID,
    authorId: E2E_AUTHOR_ID,
    spec,
    changeSummary: "Saved by the admin spec",
  });
  siteId = site.id;
  await signInOnce(browser, SERVER, STATE);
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

const access = async () => {
  const caps = await service
    .from("capability_grants")
    .select("capability")
    .eq("user_id", teamId);
  const sections = await service
    .from("section_grants")
    .select("section_id")
    .eq("user_id", teamId);
  const assigned = await service
    .from("company_assignments")
    .select("user_id")
    .eq("user_id", teamId);
  return {
    assigned: (assigned.data ?? []).length > 0,
    capabilities: (caps.data ?? []).map((r) => r.capability).sort(),
    sections: (sections.data ?? []).map((r) => r.section_id).sort(),
  };
};

test("the administrator sees everyone, with a link to manage each, and the page is accessible", async ({
  page,
}) => {
  await blockOtherHosts(page);
  await page.goto("/account");
  await page.getByRole("link", { name: "People and access" }).click();
  await expect(page).toHaveURL(`${SERVER}/admin`);
  await expect(
    page.getByRole("heading", { level: 1, name: "People and access" }),
  ).toBeVisible();
  const rows = page.getByRole("row");
  await expect(rows.filter({ hasText: "e2e-admin@e2e.invalid" })).toContainText(
    "Administrator",
  );
  await expect(rows.filter({ hasText: TEAM_EMAIL })).toContainText(
    "Team member",
  );
  expect(await axeViolations(page), "axe on /admin").toEqual([]);
  await page.getByRole("link", { name: `Manage ${TEAM_EMAIL}` }).click();
  await expect(page).toHaveURL(`${SERVER}/admin/people/${teamId}`);
  await expect(
    page.getByRole("heading", { level: 1, name: TEAM_EMAIL }),
  ).toBeVisible();
});

// UI4.3: the three admin screens at every width. They had no screenshots
// before (they need a session and data); the seeded administrator and team
// member give both. Nothing may overflow sideways, every button and link is at
// least 24px, and the new baselines are macOS only.
test("the admin screens fit at every width and keep their look", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const screens = [
    {
      name: "people",
      path: "/admin",
      heading: "People and access",
      ready: () => page.getByRole("table"),
    },
    {
      name: "person",
      path: `/admin/people/${teamId}`,
      heading: TEAM_EMAIL,
      ready: () => page.getByRole("button", { name: "Save Role" }),
    },
    {
      name: "ai",
      path: "/admin/ai",
      heading: "AI service",
      ready: () => page.getByRole("combobox", { name: "Service" }),
    },
  ];
  for (const width of SCREENSHOT_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const screen of screens) {
      await page.goto(screen.path);
      await expect(
        page.getByRole("heading", { level: 1, name: screen.heading }),
      ).toBeVisible();
      await expect(screen.ready()).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${screen.name} at ${width}px`,
      ).toBeLessThanOrEqual(width);
      // Tick boxes are 16px: the preset widens their hit area and the rows are
      // spaced (WCAG 2.2 target size, spacing exception), so they are left out.
      for (const target of await page
        .locator(
          "main a, main button:not([role='checkbox']), main [role='combobox']",
        )
        .all()) {
        if (!(await target.isVisible())) continue;
        const box = await target.boundingBox();
        expect(box, `${screen.name} target at ${width}px`).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(24);
        expect(box!.height).toBeGreaterThanOrEqual(24);
      }
      await expect(page).toHaveScreenshot(`${screen.name}-${width}.png`, {
        fullPage: true,
      });
    }
    // The AI form with another service chosen: the address field and its hint.
    await page.goto("/admin/ai");
    await chooseOption(
      page,
      "Service",
      "Another service that speaks the OpenAI format",
    );
    await expect(page.getByLabel("Service address")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `ai (other service) at ${width}px`,
    ).toBeLessThanOrEqual(width);
    await expect(page).toHaveScreenshot(`ai-other-${width}.png`, {
      fullPage: true,
    });
  }
});

test("put a team member on the company with a right and a section limit, and it is kept", async ({
  page,
}) => {
  await page.goto(`/admin/people/${teamId}`);
  expect(await access()).toEqual({
    assigned: false,
    capabilities: [],
    sections: [],
  });
  await page.getByRole("checkbox", { name: "Works on this company" }).check();
  await page.getByRole("checkbox", { name: /^Publish and unpublish/ }).check();
  const limit = page.getByRole("checkbox", { name: /^Services: / }).first();
  await limit.check();
  expect(await axeViolations(page), "axe on a person").toEqual([]);
  await page
    .getByRole("button", { name: "Save Access to E2E company" })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "The access is saved." }),
  ).toBeVisible();
  const saved = await access();
  expect(saved.assigned).toBe(true);
  expect(saved.capabilities).toEqual(["publish"]);
  expect(saved.sections).toHaveLength(1);

  // A reload shows what is stored.
  await page.reload();
  await expect(
    page.getByRole("checkbox", { name: "Works on this company" }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: /^Publish and unpublish/ }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: /^Delete/ }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: /^Services: / }).first(),
  ).toBeChecked();

  // Untick the section limit: every section again.
  await page
    .getByRole("checkbox", { name: /^Services: / })
    .first()
    .uncheck();
  await page
    .getByRole("button", { name: "Save Access to E2E company" })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "The access is saved." }),
  ).toBeVisible();
  expect((await access()).sections).toEqual([]);
});

/**
 * A team member of their own for one test, so the checks below never touch the
 * shared one the other tests lean on. Everything is removed afterwards.
 */
async function withTeamMember(
  email: string,
  run: (person: {
    id: string;
    membership: {
      organisation_id: string;
      user_id: string;
      role: "team";
    };
    access: () => Promise<{ assigned: boolean; capabilities: string[] }>;
  }) => Promise<void>,
) {
  const made = await service.auth.admin.createUser({
    email,
    password: "e2e-throwaway-password-1",
    email_confirm: true,
  });
  if (made.error) throw made.error;
  const id = made.data.user.id;
  const membership = {
    organisation_id: E2E_ORGANISATION_ID,
    user_id: id,
    role: "team" as const,
  };
  await service.from("memberships").insert(membership);
  try {
    await run({
      id,
      membership,
      access: async () => {
        const [grants, assigned] = await Promise.all([
          service
            .from("capability_grants")
            .select("capability")
            .eq("user_id", id),
          service
            .from("company_assignments")
            .select("user_id")
            .eq("user_id", id),
        ]);
        return {
          assigned: (assigned.data ?? []).length > 0,
          capabilities: (grants.data ?? []).map((r) => r.capability).sort(),
        };
      },
    });
  } finally {
    await service.from("capability_grants").delete().eq("user_id", id);
    await service.from("company_assignments").delete().eq("user_id", id);
    await service.from("memberships").delete().eq("user_id", id);
    await service.auth.admin.deleteUser(id);
  }
}

// UI4.3: the Select and the tick boxes post through hidden inputs, and React
// resets a form after its action. What the screen shows after a refused save
// must be what the next save sends, or a person would save something they
// cannot see. A throwaway person is taken out of the organisation after the
// page loads, so the first save is refused; then they are put back and the same
// form is saved again without touching it.
test("after a refused save, what the form shows is what the next save keeps", async ({
  page,
}) => {
  await withTeamMember("e2e-refused@e2e.invalid", async (person) => {
    await page.goto(`/admin/people/${person.id}`);
    const works = page.getByRole("checkbox", { name: "Works on this company" });
    const publish = page.getByRole("checkbox", {
      name: "Publish and unpublish",
    });
    await works.check();
    await publish.check();
    await chooseOption(page, "Role", "Client");
    await service.from("memberships").delete().eq("user_id", person.id);

    await page.getByRole("button", { name: "Save Role" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "not in your organisation" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Save Access to E2E company" })
      .click();
    await expect(
      page.getByRole("alert").filter({ hasText: "not in your organisation" }),
    ).toHaveCount(2);

    // What the form shows now.
    const shown = {
      works: await works.isChecked(),
      publish: await publish.isChecked(),
      role: await page.getByRole("combobox", { name: "Role" }).innerText(),
    };

    // Put the person back as a team member and save each form untouched.
    await service.from("memberships").insert(person.membership);
    await page
      .getByRole("button", { name: "Save Access to E2E company" })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "The access is saved." }),
    ).toBeVisible();
    const stored = await person.access();
    expect(stored.assigned, "assigned").toBe(shown.works);
    expect(stored.capabilities.includes("publish"), "publish right").toBe(
      shown.publish,
    );

    await page.getByRole("button", { name: "Save Role" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "The role is saved." }),
    ).toBeVisible();
    const role = await service
      .from("memberships")
      .select("role")
      .eq("user_id", person.id)
      .single();
    expect(
      { team: "Team member", client: "Client" }[role.data!.role as string],
      "role",
    ).toBe(shown.role);
  });
});

// UI4.3: right after a save, nothing on the form moves, and saving again sends
// what is shown (no reload in between). The stored rows are removed between the
// two saves, so the second save is the only thing that can put them back. The
// test waits for the page to settle after the first save (the saved message,
// then the re-rendered form with the stored values as its defaults).
test("the tick boxes keep their state after a save, and saving again sends what is shown", async ({
  page,
}) => {
  await withTeamMember("e2e-ticks@e2e.invalid", async (person) => {
    await page.goto(`/admin/people/${person.id}`);
    const works = page.getByRole("checkbox", { name: "Works on this company" });
    const remove = page.getByRole("checkbox", { name: "Delete" });
    const save = page.getByRole("button", {
      name: "Save Access to E2E company",
    });
    await works.check();
    await remove.check();
    await save.click();
    await expect(
      page.getByRole("status").filter({ hasText: "The access is saved." }),
    ).toBeVisible();
    await expect(save).toBeEnabled();
    // The re-rendered form carries the stored values as its defaults.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (document.querySelector("input[name=assigned]") as HTMLInputElement)
              .defaultChecked,
        ),
      )
      .toBe(true);
    expect(await person.access()).toEqual({
      assigned: true,
      capabilities: ["delete"],
    });
    await expect(works).toBeChecked();
    await expect(remove).toBeChecked();

    await service.from("capability_grants").delete().eq("user_id", person.id);
    await service.from("company_assignments").delete().eq("user_id", person.id);
    expect((await person.access()).assigned).toBe(false);
    await save.click();
    await expect
      .poll(person.access, { timeout: 10_000 })
      .toEqual({ assigned: true, capabilities: ["delete"] });
    // Let the second save's reset and refresh land before touching the form.
    await expect(save).toBeEnabled();
    await page.waitForLoadState("networkidle");

    await works.uncheck();
    await remove.uncheck();
    await save.click();
    await expect
      .poll(person.access, { timeout: 10_000 })
      .toEqual({ assigned: false, capabilities: [] });
  });
});

test("change a role, and the last administrator cannot be changed away", async ({
  page,
}) => {
  await page.goto(`/admin/people/${teamId}`);
  await chooseOption(page, "Role", "Client");
  await page.getByRole("button", { name: "Save Role" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "The role is saved." }),
  ).toBeVisible();
  await page.reload();
  // A client is offered only whether they see the company.
  await expect(
    page.getByRole("checkbox", { name: "Can see this company" }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: /^Publish and unpublish/ }),
  ).toHaveCount(0);
  await chooseOption(page, "Role", "Team member");
  await page.getByRole("button", { name: "Save Role" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "The role is saved." }),
  ).toBeVisible();

  // The only administrator.
  await page.goto(`/admin/people/${E2E_AUTHOR_ID}`);
  await expect(
    page.getByText(/administrator has every company/i),
  ).toBeVisible();
  await chooseOption(page, "Role", "Team member");
  await page.getByRole("button", { name: "Save Role" }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "needs at least one administrator" }),
  ).toBeVisible();
  // UI4.3: the refusal is an Alert; axe (with colour contrast) finds nothing.
  expect(await axeViolations(page), "axe with a refusal showing").toEqual([]);
  const kept = await service
    .from("memberships")
    .select("role")
    .eq("user_id", E2E_AUTHOR_ID)
    .single();
  expect(kept.data?.role).toBe("admin");
});

test("the AI service: another service without a key, a key the server cannot store, and back to the server's key", async ({
  page,
}) => {
  await page.goto("/admin/ai");
  await expect(
    page.getByText(/questionnaire answers are sent to the service you choose/i),
  ).toBeVisible();
  expect(await axeViolations(page), "axe on the AI service").toEqual([]);
  await page.getByLabel("Service address").fill("https://api.example.com/v1");
  await page.getByLabel("Model").fill("small-model");
  // This server has no encryption secret: a key is refused in words, and not stored.
  await page.getByLabel("Key").fill("sk-not-stored-1234567890");
  await page.getByRole("button", { name: "Save the AI Service" }).click();
  const alert = page
    .getByRole("alert")
    .filter({ hasText: "Keys cannot be stored on this server yet" });
  await expect(alert).toBeVisible();
  expect(await axeViolations(page), "axe with the key refusal").toEqual([]);
  // What was typed stays, except the key, which is cleared after every try.
  await expect(page.getByLabel("Service address")).toHaveValue(
    "https://api.example.com/v1",
  );
  await expect(page.getByLabel("Model")).toHaveValue("small-model");
  await expect(page.getByLabel("Key")).toHaveValue("");
  // Without a key it saves.
  await page.getByRole("button", { name: "Save the AI Service" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "The AI service is saved." }),
  ).toBeVisible();
  expect(await axeViolations(page), "axe with the saved message").toEqual([]);
  await page.reload();
  await expect(page.getByLabel("Service address")).toHaveValue(
    "https://api.example.com/v1",
  );
  await expect(page.getByLabel("Model")).toHaveValue("small-model");
  expect(await page.content()).not.toContain("sk-not-stored");
  const row = await service
    .from("ai_provider_settings")
    .select("base_url, has_key")
    .eq("organisation_id", E2E_ORGANISATION_ID)
    .single();
  expect(row.data).toEqual({
    base_url: "https://api.example.com/v1",
    has_key: false,
  });

  await page
    .getByRole("button", { name: "Use the Server's Own Claude Key Again" })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "server's own Claude key is used again" }),
  ).toBeVisible();
  const gone = await service
    .from("ai_provider_settings")
    .select("organisation_id")
    .eq("organisation_id", E2E_ORGANISATION_ID);
  expect(gone.data).toEqual([]);
});

test("what the administrator allowed shows in the editor, and the allowed save is accepted", async ({
  browser,
}) => {
  // Limit the team member to the site's first section, with no extra rights.
  const first = await service
    .from("site_versions")
    .select("spec")
    .eq("site_id", siteId)
    .order("version", { ascending: false })
    .limit(1)
    .single();
  const spec = first.data?.spec as { pages: { sections: { id: string }[] }[] };
  const sectionId = spec.pages[0].sections[0].id;
  await service
    .from("memberships")
    .update({ role: "team" })
    .eq("user_id", teamId);
  await service.from("capability_grants").delete().eq("user_id", teamId);
  await service.from("section_grants").delete().eq("user_id", teamId);
  await service.from("company_assignments").delete().eq("user_id", teamId);
  await service.from("company_assignments").insert({
    organisation_id: E2E_ORGANISATION_ID,
    company_id: E2E_COMPANY_ID,
    user_id: teamId,
  });
  await service.from("section_grants").insert({
    organisation_id: E2E_ORGANISATION_ID,
    company_id: E2E_COMPANY_ID,
    site_id: siteId,
    user_id: teamId,
    section_id: sectionId,
  });
  await signInOnce(browser, SERVER, TEAM_STATE, TEAM_EMAIL, TEAM_PASSWORD);
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: TEAM_STATE,
  });
  const page = await context.newPage();
  await blockOtherHosts(page);
  await page.goto(`/sites/${siteId}/editor`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Editing",
  );
  const sections = page.getByRole("region", { name: /^Sections on/ });
  // Closed: reordering, adding, the design, and what is site-wide.
  await expect(
    sections.getByRole("button", { name: "Add About" }),
  ).toBeDisabled();
  await expect(
    sections.getByRole("button", { name: /^Move down:/ }).first(),
  ).toBeDisabled();
  await expect(page.getByText("You may not change the design.")).toBeVisible();
  await expect(
    page
      .getByText(/page titles, search and navigation are closed to you/)
      .first(),
  ).toBeVisible();
  // Open: the section they were given.
  await sections
    .getByRole("button", { name: /^Top banner/ })
    .first()
    .click();
  const heading = page.getByRole("textbox", { name: "Heading (required)" });
  await expect(heading).toBeEnabled();
  expect(await axeViolations(page), "axe on a limited editor").toEqual([]);
  // Closed: another section, with the reason.
  await page
    .getByRole("navigation", { name: "Pages" })
    .getByRole("button", { name: /^Contact/ })
    .click();
  await sections
    .getByRole("button", { name: /^Contact/ })
    .first()
    .click();
  await expect(page.getByText(/this is not one of them/)).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: /^Heading/ }).first(),
  ).toBeDisabled();
  // The allowed change is saved by the server.
  await page
    .getByRole("navigation", { name: "Pages" })
    .getByRole("button", { name: /^Home/ })
    .click();
  await sections
    .getByRole("button", { name: /^Top banner/ })
    .first()
    .click();
  await heading.fill("Changed by the team member");
  await page.getByRole("textbox", { name: /^What changed/ }).fill("Heading");
  await page
    .getByRole("group", { name: "Save and undo" })
    .getByRole("button", { name: "Save Version" })
    .click();
  await expect(
    page
      .getByRole("group", { name: "Save and undo" })
      .getByText(/Version 2 saved\./),
  ).toBeVisible();
  await context.close();
});

test("a client can look at the editor and change nothing", async ({
  browser,
}) => {
  const email = "e2e-client@e2e.invalid";
  const password = "e2e-client-password-1";
  const made = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (made.error) throw made.error;
  const id = made.data.user.id;
  await service.from("memberships").insert({
    organisation_id: E2E_ORGANISATION_ID,
    user_id: id,
    role: "client",
  });
  await service.from("company_assignments").insert({
    organisation_id: E2E_ORGANISATION_ID,
    company_id: E2E_COMPANY_ID,
    user_id: id,
  });
  const file = "test-results/e2e-state-admin-client.json";
  await signInOnce(browser, SERVER, file, email, password);
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: file,
  });
  const page = await context.newPage();
  await blockOtherHosts(page);
  await page.goto(`/sites/${siteId}/editor`);
  await expect(page.getByRole("note")).toContainText(
    "clients cannot edit it yet",
  );
  // Looking is allowed: choose a section, and its fields are there but closed.
  await page
    .getByRole("region", { name: /^Sections on/ })
    .getByRole("button", { name: /^Top banner/ })
    .first()
    .click();
  await expect(
    page.getByRole("textbox", { name: "Heading (required)" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save Version" })).toHaveCount(
    0,
  );
  expect(await axeViolations(page), "axe on a client's editor").toEqual([]);
  await context.close();
});

test("a team member sees no admin link, and the admin screens say only an administrator can use them", async ({
  browser,
}) => {
  await signInOnce(browser, SERVER, TEAM_STATE, TEAM_EMAIL, TEAM_PASSWORD);
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: TEAM_STATE,
  });
  const page = await context.newPage();
  await blockOtherHosts(page);
  await page.goto("/account");
  await expect(
    page.getByRole("link", { name: "People and access" }),
  ).toHaveCount(0);
  for (const path of ["/admin", `/admin/people/${teamId}`, "/admin/ai"]) {
    await page.goto(path);
    // Next has an empty alert of its own for route changes: ask for the page's.
    await expect(page.locator("main [role='alert']")).toContainText(
      "Only an administrator",
    );
    await expect(page.getByRole("button", { name: /^Save/ })).toHaveCount(0);
  }
  await context.close();
});

// P5.9: the agency invites a client to a company, the client opens the link,
// chooses a password, lands on that company's questionnaire and sends the
// answers: version 1, authored by the client, and no AI is called.
test("an administrator invites a client to a company; the client answers and the answers arrive as version 1, with no AI call", async ({
  page,
  browser,
}) => {
  const email = "e2e-invited-client@e2e.invalid";
  const password = "e2e-invited-password-1";
  // A fresh company with no site, so the questionnaire is still to do.
  const created = await service
    .from("companies")
    .insert({ organisation_id: E2E_ORGANISATION_ID, name: "Client company" })
    .select("id")
    .single();
  const companyId = created.data!.id;

  await page.goto("/invite");
  await page.getByLabel("Email of the person to invite").fill(email);
  await chooseOption(page, "Role", "Client");
  await chooseOption(
    page,
    /^Company whose questionnaire they open/,
    "Client company",
  );
  expect(await axeViolations(page), "axe on the invite form").toEqual([]);
  await page.getByRole("button", { name: "Make Invitation Link" }).click();
  const link = await page.getByLabel("Invitation link").inputValue();
  expect(new URL(link).searchParams.get("next")).toBe(
    `/companies/${companyId}/questionnaire`,
  );

  // The client: not signed in, opens the link.
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: ANONYMOUS,
  });
  const client = await context.newPage();
  await blockOtherHosts(client);
  await client.emulateMedia({ reducedMotion: "reduce" });
  await client.goto(link);
  await expect(
    client.getByRole("heading", { level: 1, name: "Choose a password" }),
  ).toBeVisible();
  await client.getByLabel("New password", { exact: true }).fill(password);
  await client.getByLabel("Type it again").fill(password);
  await client.getByRole("button", { name: /^Save/ }).click();
  await expect(client).toHaveURL(
    `${SERVER}/companies/${companyId}/questionnaire`,
  );
  await expect(
    client.getByRole("heading", {
      level: 1,
      name: "Tell us about your business",
    }),
  ).toBeVisible();

  for (const step of STEP_FILLERS) {
    await expect(client.getByRole("heading", { level: 2 })).toHaveText(
      step.heading,
    );
    if (step.id === "brand") {
      // X.32: a client may upload a logo: a real 1x1 PNG, read back by the
      // server, stored under the company's client-logo folder.
      await expect(
        client.getByText(/Uploading is not available here/),
      ).toHaveCount(0);
      await expect(
        client.getByText(/PNG, JPEG or WebP picture, up to 2 MB/),
      ).toBeVisible();
      await client.getByLabel("Logo file").setInputFiles({
        name: "logo.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
          "base64",
        ),
      });
      await expect(client.getByText("Logo uploaded.")).toBeVisible();
      await expect(client.getByAltText("Your uploaded logo")).toBeVisible();
    }
    if (step.id === "proof") {
      // P3.25b: a client may upload photos: two real 1x1 PNGs, each read back
      // by the server and stored under the company's client-photo folder. A
      // photo without a description stops the step.
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
        "base64",
      );
      await expect(
        client.getByText(/PNG, JPEG or WebP picture, up to 5 MB each/),
      ).toBeVisible();
      for (const n of [1, 2]) {
        await client.getByLabel("Photo file").setInputFiles({
          name: `front-${n}.png`,
          mimeType: "image/png",
          buffer: png,
        });
        await expect(client.getByLabel(`Photo ${n} description`)).toBeVisible();
      }
      await client.getByRole("button", { name: "Next" }).click();
      await expect(client.locator("main [role='alert']")).toContainText(
        "Describe this photo in a few words.",
      );
      await client.getByLabel("Photo 1 description").fill("The shop front");
      await client.getByLabel("Photo 2 description").fill("Fresh loaves");
      expect(await axeViolations(client), "axe on the photos").toEqual([]);
      // Removing only takes it out of the answers; the stored file stays.
      await client.getByRole("button", { name: "Remove Photo 2" }).click();
      await client.getByLabel("Photo file").setInputFiles({
        name: "back.png",
        mimeType: "image/png",
        buffer: png,
      });
      await client.getByLabel("Photo 2 description").fill("The bakers at work");
    }
    await step.fill(client);
    await next(client);
  }
  await expect(client.getByRole("heading", { level: 2 })).toHaveText("Review");
  await client.getByRole("button", { name: "Finish Questionnaire" }).click();
  await expect(
    client.getByRole("heading", { level: 2, name: "Send your answers" }),
  ).toBeVisible();
  expect(await axeViolations(client), "axe on the send step").toEqual([]);
  await client.getByRole("button", { name: "Send My Answers" }).click();
  await expect(
    client.getByRole("heading", { level: 2, name: "Thank you" }),
  ).toBeVisible();

  // Version 1, by the client, from the questionnaire; nothing was written by an AI.
  const sites = await service
    .from("sites")
    .select(
      "id, site_versions!site_versions_site_same_organisation_fkey(version, author_id, change_summary, spec)",
    )
    .eq("company_id", companyId);
  expect(sites.data).toHaveLength(1);
  const versions = sites.data![0].site_versions as unknown as {
    version: number;
    author_id: string;
    change_summary: string;
    spec: unknown;
  }[];
  expect(versions).toHaveLength(1);
  expect(versions[0]).toMatchObject({
    version: 1,
    change_summary: "Created from the questionnaire",
  });
  const account = (
    await service.auth.admin.listUsers({ perPage: 200 })
  ).data.users.find((u) => u.email === email);
  expect(versions[0].author_id).toBe(account!.id);
  expect(await readUsage(stack)).toEqual([]);
  // X.32: the logo and its icon are stored under the company's client-logo folder.
  const stored = await service.storage
    .from("media")
    .list(`org/${E2E_ORGANISATION_ID}/company/${companyId}/client-logo/1`);
  expect(stored.data?.map((file) => file.name).sort()).toEqual([
    "icon.png",
    "logo.png",
  ]);

  // P3.25b: three photos were stored (one was removed from the answers only),
  // and the saved answers hold the two that were kept, with their descriptions.
  const photos = await service.storage
    .from("media")
    .list(`org/${E2E_ORGANISATION_ID}/company/${companyId}/client-photo`);
  expect(photos.data?.map((folder) => folder.name).sort()).toEqual([
    "1",
    "2",
    "3",
  ]);
  const proof = (
    versions[0].spec as {
      source: {
        questionnaireAnswers: {
          proof?: { photos?: { alt: string; url: string }[] };
        };
      };
    }
  ).source.questionnaireAnswers.proof;
  expect(proof?.photos?.map((photo) => photo.alt)).toEqual([
    "The shop front",
    "The bakers at work",
  ]);
  expect(
    proof?.photos?.map((photo) => photo.url.split("/client-photo/")[1]),
  ).toEqual(["1/photo.png", "3/photo.png"]);

  // Opened again, the page says it was done and shows no form; the client can reach it from the account.
  await client.goto(`/companies/${companyId}/questionnaire`);
  await expect(client.getByText("already sent")).toBeVisible();
  await client.goto("/account");
  // A client has no "New site" link: writing a site is the team's (P5.10).
  await expect(client.getByRole("link", { name: "New Site" })).toHaveCount(0);
  await expect(
    client.getByRole("link", { name: "Open the questionnaire" }),
  ).toHaveAttribute("href", `/companies/${companyId}/questionnaire`);
  // The client cannot open another company's questionnaire.
  await client.goto(`/companies/${E2E_COMPANY_ID}/questionnaire`);
  await expect(client.locator("main [role='alert']")).toContainText(
    "not available to you",
  );
  await context.close();
});

test("a visitor who is not signed in is sent to sign-in", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: ANONYMOUS,
  });
  const page = await context.newPage();
  for (const path of ["/admin", "/admin/ai"]) {
    await page.goto(path);
    expect(new URL(page.url()).pathname).toBe("/sign-in");
  }
  await context.close();
});
