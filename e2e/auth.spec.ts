import { expect, test, type Page } from "@playwright/test";
import {
  E2E_EMAIL,
  E2E_PASSWORD,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";
import { blockOtherHosts } from "./support/questionnaire";
import { chooseOption } from "./support/select";
import { signOutFromMenu } from "./support/sign-in";
import { SCREENSHOT_WIDTHS } from "../screenshots/widths";

/**
 * P5.1: sign in, sign out, and an invitation, in a real browser against the
 * real server and the real local Supabase Auth. No email is sent anywhere (the
 * invitation is a link the administrator passes on) and no AI is called. The
 * seeded administrator is the same one the other specs sign in as.
 *
 * Serial, and after the other specs that use the seeded organisation
 * (`playwright.config.ts`): it seeds and removes the same organisation.
 */

const SERVER = "http://localhost:3100";
const NEW_EMAIL = "new-client@e2e.invalid";
const NEW_PASSWORD = "a-brand-new-password-9";

test.describe.configure({ mode: "serial" });
test.use({ baseURL: SERVER });

let stack: LocalStack;

test.beforeAll(async () => {
  stack = requireLocalStack();
  await seedTestOrganisation(stack, {
    baseUrl: "http://127.0.0.1:9/v1",
    model: "unused",
  });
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
    return results.violations.map((v) => v.id);
  });
}

/** The page's own message (Next.js has an empty alert of its own for route changes). */
const alertOf = (page: Page) => page.locator("main [role='alert']");

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign In" }).click();
}

test("the sign-in page is accessible, and a wrong password says so without saying which part", async ({
  page,
}) => {
  const attempts = await blockOtherHosts(page);
  await page.goto("/sign-in");
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign in" }),
  ).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await signIn(page, E2E_EMAIL, "not the password at all");
  await expect(alertOf(page)).toHaveText(
    "The email or the password is not right.",
  );
  await expect(page).toHaveURL(/\/sign-in$/);
  // What was typed is kept (never the password).
  await expect(page.getByLabel("Email")).toHaveValue(E2E_EMAIL);
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");

  // An address with no account gets the same words.
  await signIn(page, "nobody@e2e.invalid", "not the password at all");
  await expect(alertOf(page)).toHaveText(
    "The email or the password is not right.",
  );
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Faccount$/);
  expect(attempts).toEqual([]);
});

test("sign in, see the account, sign out, and the account is closed again", async ({
  page,
}) => {
  await page.goto("/sign-in?next=%2Faccount");
  await signIn(page, E2E_EMAIL, E2E_PASSWORD);
  await expect(page).toHaveURL(/\/account$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Your account" }),
  ).toBeVisible();
  await expect(page.getByText(E2E_EMAIL).first()).toBeVisible();
  await expect(page.getByText("Administrator")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // The session survives a reload.
  await page.reload();
  await expect(page.getByText(E2E_EMAIL).first()).toBeVisible();

  await signOutFromMenu(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Faccount$/);
  await page.goBack();
  await expect(
    page.getByRole("heading", { level: 1, name: "Your account" }),
  ).toHaveCount(0);
});

test("on a phone the Sidebar opens from the top bar and holds Sign Out", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto("/sign-in?next=%2Fcompanies");
  await signIn(page, E2E_EMAIL, E2E_PASSWORD);
  await expect(page).toHaveURL(/\/companies$/);
  // Closed: the account menu is not on the page.
  await expect(page.getByRole("button", { name: "Account Menu" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Toggle Sidebar" }).click();
  const dialog = page.getByRole("dialog", { name: "Sidebar" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Companies" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await signOutFromMenu(page, dialog);
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("shell layout, keyboard and touch targets at every width", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/sign-in?next=%2Faccount");
  await signIn(page, E2E_EMAIL, E2E_PASSWORD);
  await expect(page).toHaveURL(/\/account$/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of SCREENSHOT_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/account");
    await expect(
      page.getByRole("heading", { name: "Your account" }),
    ).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: "Skip to main content" }),
    ).toBeFocused();
    await page
      .getByRole("link", { name: "Skip to main content" })
      .evaluate((el) => el.blur());
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await expect(page).toHaveScreenshot(`shell-${width}.png`);
    if (width < 768) {
      await page.getByRole("button", { name: "Toggle Sidebar" }).click();
      await expect(page.getByRole("dialog", { name: "Sidebar" })).toBeVisible();
      await expect(page).toHaveScreenshot(`shell-sidebar-${width}.png`);
    }
    const nav = page.getByRole("navigation", { name: "Account" });
    await expect(
      nav.getByRole("link", { name: "Account", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    for (const target of await page
      .locator(
        'header button, nav[aria-label="Account"] a, button:has-text("Account Menu")',
      )
      .all()) {
      if (!(await target.isVisible())) continue;
      const box = await target.boundingBox();
      expect(box, `target at ${width}px`).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(24);
      expect(box!.height).toBeGreaterThanOrEqual(24);
    }
    await page.getByRole("button", { name: "Account Menu" }).click();
    await expect(page.getByRole("menu")).toContainText(E2E_EMAIL);
    for (const item of await page.getByRole("menuitem").all()) {
      const box = await item.boundingBox();
      expect(box, `menu item at ${width}px`).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(24);
      expect(box!.height).toBeGreaterThanOrEqual(24);
    }
    await expect(page).toHaveScreenshot(`shell-menu-${width}.png`);
    await page.keyboard.press("Escape");
  }
});

test("the account menu opens from the keyboard, Escape closes it and focus returns", async ({
  page,
}) => {
  await page.goto("/sign-in?next=%2Faccount");
  await signIn(page, E2E_EMAIL, E2E_PASSWORD);
  await expect(page).toHaveURL(/\/account$/);
  // A fresh load: the skip link is still the first stop.
  await page.goto("/account");
  await expect(
    page.getByRole("button", { name: "Account Menu" }),
  ).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to main content" }),
  ).toBeFocused();
  const trigger = page.getByRole("button", { name: "Account Menu" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu).toContainText(E2E_EMAIL);
  await expect(menu.getByRole("menuitem", { name: "Account" })).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  // Enter on Sign Out signs out.
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: "Sign Out" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("after sign-in the person goes where they were going, and only to this site", async ({
  page,
}) => {
  await page.goto("/questionnaire");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fquestionnaire$/);
  await signIn(page, E2E_EMAIL, E2E_PASSWORD);
  await expect(page).toHaveURL(/\/questionnaire$/);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    "Your Business",
  );
  await signOutFromMenu(page);

  // An address that is not a path on this site is ignored.
  for (const next of ["//evil.example", "https://evil.example", "/\\evil"]) {
    await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
    await signIn(page, E2E_EMAIL, E2E_PASSWORD);
    await expect(page, next).toHaveURL(`${SERVER}/account`);
    await signOutFromMenu(page);
  }
});

test("an administrator invites a client; the client accepts, chooses a password and signs in", async ({
  browser,
}) => {
  // --- the administrator makes the link -------------------------------------
  const adminContext = await browser.newContext({ baseURL: SERVER });
  const admin = await adminContext.newPage();
  await admin.goto("/sign-in?next=%2Finvite");
  await signIn(admin, E2E_EMAIL, E2E_PASSWORD);
  await expect(
    admin.getByRole("heading", { level: 1, name: "Invite a person" }),
  ).toBeVisible();
  expect(await axeViolations(admin)).toEqual([]);

  await admin.getByLabel("Email of the person to invite").fill(NEW_EMAIL);
  await chooseOption(admin, "Role", "Client");
  await admin.getByRole("button", { name: "Make Invitation Link" }).click();
  await expect(admin.getByRole("status")).toContainText(
    `Invitation ready for ${NEW_EMAIL}.`,
  );
  await expect(admin.getByRole("status")).toContainText("No email was sent");
  let link = await admin.getByLabel("Invitation link").inputValue();
  expect(link).toMatch(new RegExp(`^${SERVER}/auth/accept\\?token_hash=`));
  expect(link).toContain("type=invite");
  expect(await axeViolations(admin)).toEqual([]);

  // Inviting the same address again (a lost link) makes a new link that
  // replaces the first one, and keeps the role.
  await admin.getByLabel("Email of the person to invite").fill(NEW_EMAIL);
  await chooseOption(admin, "Role", "Administrator");
  await admin.getByRole("button", { name: "Make Invitation Link" }).click();
  await expect(admin.getByRole("status")).toContainText(
    "this link replaces the earlier one, and their role is unchanged",
  );
  const firstLink = link;
  link = await admin.getByLabel("Invitation link").inputValue();
  expect(link).not.toBe(firstLink);

  // --- the client opens it -------------------------------------------------
  const clientContext = await browser.newContext({ baseURL: SERVER });
  const client = await clientContext.newPage();
  await blockOtherHosts(client);
  await client.goto(link);
  await expect(client).toHaveURL(/\/auth\/set-password$/);
  await expect(
    client.getByRole("heading", { level: 1, name: "Choose a password" }),
  ).toBeVisible();
  expect(await axeViolations(client)).toEqual([]);

  // A short password and two that differ are refused, with what to do.
  await client.getByLabel("New password", { exact: true }).fill("short");
  await client.getByLabel("Type it again").fill("short");
  await client.getByRole("button", { name: "Save Password" }).click();
  await expect(alertOf(client)).toHaveText("Use at least 10 characters.");
  await client.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await client.getByLabel("Type it again").fill(`${NEW_PASSWORD}x`);
  await client.getByRole("button", { name: "Save Password" }).click();
  await expect(alertOf(client)).toHaveText(
    "The two passwords are not the same.",
  );
  await client.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await client.getByLabel("Type it again").fill(NEW_PASSWORD);
  await client.getByRole("button", { name: "Save Password" }).click();
  await expect(client).toHaveURL(/\/account\?password=saved$/);
  await expect(client.getByText("Your password is saved.")).toBeVisible();
  await expect(client.getByText(NEW_EMAIL).first()).toBeVisible();
  await expect(client.getByText("Client", { exact: true })).toBeVisible();

  // A client is not an administrator: no Invite link, and the page says no.
  await expect(client.getByRole("link", { name: "Invite" })).toHaveCount(0);
  await client.goto("/invite");
  await expect(alertOf(client)).toHaveText(
    "Only an administrator can invite people.",
  );
  await expect(client.getByLabel("Email of the person to invite")).toHaveCount(
    0,
  );

  // --- the link works once, and the replaced one never did -------------------------------------------------
  const again = await browser.newContext({ baseURL: SERVER });
  const reused = await again.newPage();
  await reused.goto(link);
  await expect(reused).toHaveURL(/\/sign-in\?error=invite$/);
  await expect(reused.getByRole("status")).toContainText(
    "That invitation link did not work.",
  );
  await reused.goto(firstLink);
  await expect(reused).toHaveURL(/\/sign-in\?error=invite$/);
  await again.close();

  // --- and the client can sign in with the new password ---------------------
  await signOutFromMenu(client);
  await client.goto("/sign-in");
  await signIn(client, NEW_EMAIL, NEW_PASSWORD);
  await expect(client).toHaveURL(/\/account$/);
  await expect(client.getByText("Client", { exact: true })).toBeVisible();

  await clientContext.close();
  await adminContext.close();
});

test("a bad invitation link goes to sign-in with a fixed notice, whatever the address says", async ({
  page,
}) => {
  for (const query of [
    "",
    "?token_hash=nonsense&type=invite",
    "?token_hash=nonsense&type=recovery",
    "?token_hash=nonsense&type=signup",
  ]) {
    await page.goto(`/auth/accept${query}`);
    await expect(page, query).toHaveURL(/\/sign-in\?error=invite$/);
    await expect(page.getByRole("status"), query).toContainText(
      "That invitation link did not work.",
    );
  }
  // The notice comes from a fixed list: the address cannot put words in it.
  await page.goto("/sign-in?error=You%20won%20a%20prize");
  await expect(page.getByRole("status")).toHaveCount(0);
});
