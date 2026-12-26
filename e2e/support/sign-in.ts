import {
  expect,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./e2e-stack";

/**
 * An empty session. Playwright gives `browser.newContext()` the `use` options
 * of the file, `storageState` included, so a context that must be a visitor
 * (not signed in) says so with this.
 */
export const ANONYMOUS = { cookies: [], origins: [] };

/**
 * Sign in as the seeded administrator (`seedTestOrganisation`), or as the person
 * whose address and password are given, through the real
 * sign-in page and keep the session in a file, so a spec signs in once and
 * every page and context it opens starts signed in
 * (`test.use({ storageState })`, or `newContext({ storageState })`).
 *
 * Why once: Supabase limits sign-ins (30 per five minutes here), and a spec
 * opens the editor dozens of times. The seeding wipes the person and their
 * session with `removeTestOrganisation`, so call this after seeding.
 */
export async function signInOnce(
  browser: Browser,
  baseURL: string,
  file: string,
  email: string = E2E_EMAIL,
  password: string = E2E_PASSWORD,
): Promise<string> {
  const context = await browser.newContext({
    baseURL,
    storageState: ANONYMOUS,
  });
  const page = await context.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).toHaveURL(/\/account$/);
  await context.storageState({ path: file });
  await context.close();
  return file;
}

/**
 * Sign Out from the account menu in the Sidebar footer: open it, choose Sign
 * Out. `scope` is the Sidebar dialog on a phone (the footer is inside it).
 */
export async function signOutFromMenu(page: Page, scope?: Locator) {
  await (scope ?? page).getByRole("button", { name: "Account Menu" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
}
