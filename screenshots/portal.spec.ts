import { expect, test, type Page } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";

/**
 * P6.1: the client portal screens at every width (one Playwright project each,
 * `screenshots/widths.ts`), on fixed data (`/dev/portal/<state>`: nothing is
 * read from a database and no session is needed).
 */

async function open(page: Page, state: string) {
  const attempts = await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/dev/portal/${state}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return attempts;
}

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`portal-${name}.png`, { fullPage: true });

test("the list of projects, and an empty one", async ({ page }) => {
  const attempts = await open(page, "list");
  await shot(page, "list");
  await open(page, "list-empty");
  await shot(page, "list-empty");
  expect(attempts).toEqual([]);
});

test("a project: the preview, the pages and the versions", async ({ page }) => {
  const attempts = await open(page, "project");
  await expect(page.frameLocator("iframe").locator("main")).toBeVisible();
  await shot(page, "project");
  // The fixture site names its own images and icon (`*.example`), and the
  // site's page asks for its fonts; nothing of the CRM's own goes elsewhere.
  expect(
    attempts.filter(
      (a) =>
        !new URL(a).hostname.endsWith(".example") && !a.includes("fonts.g"),
    ),
  ).toEqual([]);
});

test("an older version, a project with no site, and a refusal", async ({
  page,
}) => {
  await open(page, "project-old-version");
  await expect(page.frameLocator("iframe").locator("main")).toBeVisible();
  await shot(page, "project-old-version");
  await open(page, "project-no-site");
  await shot(page, "project-no-site");
  await open(page, "project-refused");
  await shot(page, "project-refused");
});
