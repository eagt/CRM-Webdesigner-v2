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

/** Wait until every image in the preview frame has loaded or failed (they are blocked here), so the shot is of a settled page. */
async function settled(page: Page) {
  await page
    .frameLocator("iframe")
    .locator("body")
    .evaluate(async (body) => {
      await Promise.all(
        [...body.querySelectorAll("img")].map((img) =>
          img.complete
            ? null
            : new Promise((done) => {
                img.onload = img.onerror = done;
              }),
        ),
      );
    });
}

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`portal-${name}.png`, { fullPage: true });

/**
 * The review shots are of the comments panel. The site inside the frame is
 * covered by the section and template shots, and its text anti-aliasing varies
 * by a few pixels between runs at 360px, so the frame is masked here (the pin
 * is checked in the DOM instead).
 */
const shotPanel = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`portal-${name}.png`, {
    fullPage: true,
    mask: [page.locator("iframe")],
  });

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
  await settled(page);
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

test("the same project for a team member and for a client", async ({
  page,
}) => {
  for (const state of ["project-team", "project-client"]) {
    await open(page, state);
    await expect(page.frameLocator("iframe").locator("main")).toBeVisible();
    await settled(page);
    await shotPanel(page, state);
  }
});

test("an older version, a project with no site, and a refusal", async ({
  page,
}) => {
  await open(page, "project-old-version");
  await expect(page.frameLocator("iframe").locator("main")).toBeVisible();
  await settled(page);
  await shot(page, "project-old-version");
  await open(page, "project-no-site");
  await shot(page, "project-no-site");
  await open(page, "project-refused");
  await shot(page, "project-refused");
});

test("comments: the threads, a pinned comment being written, and a refusal", async ({
  page,
}) => {
  await open(page, "review");
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("main")).toBeVisible();
  await expect(frame.locator("[data-portal-pin='1']")).toBeAttached();
  await settled(page);
  await shotPanel(page, "review");
  // A click on the page chooses a section and a point, as a person would.
  await frame
    .locator("main > *")
    .nth(1)
    .click({ position: { x: 4, y: 4 } });
  await page
    .getByLabel("Your comment", { exact: true })
    .fill("Could this part have a photo?");
  await expect(page.getByText(/Pinned to a point/)).toBeVisible();
  await settled(page);
  await shotPanel(page, "review-writing");
  await open(page, "review-failed");
  await page
    .getByLabel("Your comment", { exact: true })
    .fill("This will not go through.");
  await page.getByRole("button", { name: "Send Comment" }).click();
  await expect(page.locator("main [role='alert']")).toBeVisible();
  await shotPanel(page, "review-failed");
});

test("project notes, and a refusal", async ({ page }) => {
  await open(page, "notes");
  await shot(page, "notes");
  await open(page, "notes-failed");
  await page.getByLabel("Your note").fill("This will not go through.");
  await page.getByRole("button", { name: "Add Note" }).click();
  await expect(page.locator("main [role='alert']")).toBeVisible();
  await shot(page, "notes-failed");
});

test("review states: none, none for a client, requested, approved, changes, and a refusal", async ({
  page,
}) => {
  for (const state of [
    "state-none",
    "state-none-client",
    "state-requested",
    "state-approved",
    "state-changes",
  ]) {
    await open(page, state);
    await shot(page, state);
  }
  await open(page, "state-requested-failed");
  await page.getByRole("button", { name: "Approve This Version" }).click();
  await expect(page.locator("main p[role='alert']")).toBeVisible();
  await shot(page, "state-requested-failed");
});

/**
 * X.25 Part B: the two review modes, Mark Up (tablet and up; a phone has no
 * underlining) and the comment box, which is beside the preview from tablet
 * up and a sheet at the bottom on a phone (opened by a tap).
 */
test("review modes: Check Functionality, Mark Up, and the comment box", async ({
  page,
}) => {
  await open(page, "review");
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("main")).toBeVisible();
  await settled(page);

  await page.getByRole("radio", { name: /Check Functionality/ }).check();
  await expect(page.getByRole("button", { name: "Send Comment" })).toHaveCount(
    0,
  );
  await shotPanel(page, "review-functionality");

  await page.getByRole("radio", { name: /Check UI/ }).check();
  const width = page.viewportSize()?.width ?? 0;
  if (width >= 768) {
    await page.getByRole("button", { name: "Mark Up" }).click();
    await expect(page.getByRole("button", { name: "Mark Up" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await shotPanel(page, "review-markup");
  } else {
    await expect(page.getByRole("button", { name: "Mark Up" })).toBeHidden();
  }

  await page.getByRole("button", { name: "Comment on the Whole Site" }).click();
  await expect(
    page.getByRole("button", { name: "Send Comment" }),
  ).toBeVisible();
  await settled(page);
  await shotPanel(page, "review-box");
});
