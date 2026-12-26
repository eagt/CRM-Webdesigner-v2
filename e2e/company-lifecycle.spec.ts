import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import type { Database } from "../src/types/database.types";
import {
  E2E_ORGANISATION_ID,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";
import { signInOnce } from "./support/sign-in";

/**
 * Create, rename, delete and restore a company, as a team member, who is assigned to each
 * company they create, in a real browser against the real server and the real
 * local database: the dialogs, the keyboard, a stale name, the direct route of
 * a deleted company, and a narrow screen. No AI and no email are involved.
 */

const SERVER = "http://localhost:3100";
const STATE = "test-results/e2e-state-company-team.json";
const TEAM_EMAIL = "e2e-company-team@e2e.invalid";
const TEAM_PASSWORD = "e2e-team-password-1";

test.use({ storageState: STATE });
test.describe.configure({ mode: "serial" });

let stack: LocalStack;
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
  const { error } = await service.from("memberships").insert({
    organisation_id: E2E_ORGANISATION_ID,
    user_id: made.data.user.id,
    role: "team",
  });
  if (error) throw error;
  await signInOnce(browser, SERVER, STATE, TEAM_EMAIL, TEAM_PASSWORD);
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

const stored = async (name: string) =>
  (
    await service
      .from("companies")
      .select("id, name, archived_at")
      .eq("organisation_id", E2E_ORGANISATION_ID)
      .eq("name", name)
  ).data ?? [];

test("a team member creates a company and is assigned to it", async ({
  page,
}) => {
  await page.goto("/companies");
  await page.getByRole("button", { name: "Create Company" }).click();
  const dialog = page.getByRole("dialog", { name: "Create company" });
  await expect(dialog.getByLabel("Company name")).toBeFocused();
  expect(await axeViolations(page), "axe with the dialog open").toEqual([]);
  // A blank name is refused with a message tied to the field.
  await dialog.getByLabel("Company name").fill("   ");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("1 to 120");
  await expect(dialog.getByLabel("Company name")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await dialog.getByLabel("Company name").fill("  E2E Bakery  ");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toContainText("Company created.");
  await expect(page.getByRole("link", { name: "E2E Bakery" })).toBeVisible();
  expect(await stored("E2E Bakery")).toHaveLength(1);
});

test("Escape closes a dialog and focus returns to the button that opened it", async ({
  page,
}) => {
  await page.goto("/companies");
  const edit = page.getByRole("button", { name: "Edit E2E Bakery" });
  await edit.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Edit company" });
  await expect(dialog.getByLabel("Company name")).toHaveValue("E2E Bakery");
  await expect(dialog.getByLabel("Company name")).toBeFocused();
  // Focus stays inside the modal.
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  expect(
    await page.evaluate(
      () => !!document.activeElement?.closest("[role='dialog']"),
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
});

test("renaming keeps the input on a failure and updates the card on success", async ({
  page,
}) => {
  await page.goto("/companies");
  await page.getByRole("button", { name: "Edit E2E Bakery" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit company" });
  // Someone else renames it while the dialog is open.
  const [row] = await stored("E2E Bakery");
  await service
    .from("companies")
    .update({ name: "E2E Bakery (other)" })
    .eq("id", row.id);
  await dialog.getByLabel("Company name").fill("E2E Bakehouse");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("changed");
  await expect(dialog.getByLabel("Company name")).toHaveValue("E2E Bakehouse");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await page.getByRole("button", { name: "Edit E2E Bakery (other)" }).click();
  await dialog.getByLabel("Company name").fill("E2E Bakehouse");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toContainText("Company name saved.");
  await expect(page.getByRole("link", { name: "E2E Bakehouse" })).toBeVisible();
  expect(await stored("E2E Bakehouse")).toHaveLength(1);
});

test("deleting needs the exact current name, hides the company, and it can be restored", async ({
  page,
}) => {
  await page.goto("/companies");
  const [row] = await stored("E2E Bakehouse");
  await page.getByRole("button", { name: "Delete E2E Bakehouse" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete E2E Bakehouse" });
  const confirm = dialog.getByRole("button", { name: "Delete Company" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Company name").fill("e2e bakehouse");
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Company name").fill("E2E Bakehouse");
  await expect(confirm).toBeEnabled();

  // The name changes behind the dialog: the server refuses, nothing is archived.
  await service
    .from("companies")
    .update({ name: "E2E Bakehouse 2" })
    .eq("id", row.id);
  await confirm.click();
  await expect(dialog.getByRole("alert")).toContainText("changed");
  expect((await stored("E2E Bakehouse 2"))[0].archived_at).toBeNull();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Back to a name the dialog knows, then delete for real.
  await service
    .from("companies")
    .update({ name: "E2E Bakehouse" })
    .eq("id", row.id);
  await page.reload();
  await page.getByRole("button", { name: "Delete E2E Bakehouse" }).click();
  await dialog.getByLabel("Company name").fill("E2E Bakehouse");
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toContainText("Company deleted.");
  await expect(page.getByRole("link", { name: "E2E Bakehouse" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Restore E2E Bakehouse" }),
  ).toBeVisible();
  expect((await stored("E2E Bakehouse"))[0].archived_at).not.toBeNull();

  // The direct address of a deleted company says it is not available.
  await page.goto(`/companies/${row.id}`);
  await expect(page.getByText("not available to you")).toBeVisible();

  // Restore it.
  await page.goto("/companies");
  await page.getByRole("button", { name: "Restore E2E Bakehouse" }).click();
  await expect(page.getByRole("status")).toContainText(
    "E2E Bakehouse restored.",
  );
  await expect(page.getByRole("link", { name: "E2E Bakehouse" })).toBeVisible();
  expect((await stored("E2E Bakehouse"))[0].archived_at).toBeNull();
});

test("the list and its controls fit a 320px screen, even with a long name", async ({
  page,
}) => {
  const [row] = await stored("E2E Bakehouse");
  await service
    .from("companies")
    .update({ name: "A Very Long Company Name ".repeat(4).trim() })
    .eq("id", row.id);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/companies");
  await expect(
    page.getByRole("button", { name: /^Edit A Very/ }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await axeViolations(page), "axe at 320px").toEqual([]);
});
