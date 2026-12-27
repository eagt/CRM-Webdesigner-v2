import { chooseOptionAt } from "../e2e/support/select";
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

/**
 * Like shotPanel, for shots where the comment box floats over the frame: a
 * mask would paint over the box, so the frame is made invisible instead (it
 * keeps its space).
 */
async function shotBox(page: Page, name: string) {
  await page.addStyleTag({ content: "iframe { visibility: hidden; }" });
  await expect(page).toHaveScreenshot(`portal-${name}.png`, {
    fullPage: true,
  });
}

test("the list of companies, and an empty one", async ({ page }) => {
  const attempts = await open(page, "list");
  await shot(page, "list");
  await open(page, "list-empty");
  await shot(page, "list-empty");
  expect(attempts).toEqual([]);
});

test("a company: the preview, the pages and the versions", async ({ page }) => {
  const attempts = await open(page, "company");
  await expect(page.frameLocator("iframe").locator("main")).toBeVisible();
  await settled(page);
  await shot(page, "company");
  // The fixture site names its own images and icon (`*.example`), and the
  // site's page asks for its fonts; nothing of the CRM's own goes elsewhere.
  expect(
    attempts.filter(
      (a) =>
        !new URL(a).hostname.endsWith(".example") && !a.includes("fonts.g"),
    ),
  ).toEqual([]);
});

test("the same company for a team member and for a client", async ({
  page,
}) => {
  for (const state of ["company-team", "company-client"]) {
    await open(page, state);
    await expect(page.frameLocator("iframe").locator("main")).toBeVisible();
    await settled(page);
    await shotPanel(page, state);
  }
});

test("an older version, a company with no site, and a refusal", async ({
  page,
}) => {
  await open(page, "company-old-version");
  await expect(page.frameLocator("iframe").locator("main")).toBeVisible();
  await settled(page);
  await shot(page, "company-old-version");
  await open(page, "company-no-site");
  await shot(page, "company-no-site");
  await open(page, "company-refused");
  await shot(page, "company-refused");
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
  // The button on the right asks which section, from a drop-down.
  await page.getByRole("button", { name: "Comment on a Section" }).click();
  const written = page.getByRole("dialog");
  await chooseOptionAt(page, written, "Section", 2);
  await expect(written).toBeVisible();
  await written
    .getByLabel("Your comment", { exact: true })
    .fill("Could this part have a photo?");
  await settled(page);
  await shotBox(page, "review-writing");
  await open(page, "review-failed");
  await page.getByRole("button", { name: "Comment on a Section" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Your comment", { exact: true })
    .fill("This will not go through.");
  await page.getByRole("button", { name: "Send Comment" }).click();
  await expect(page.locator("main [role='alert']")).toBeVisible();
  await shotPanel(page, "review-failed");
});

test("company notes, and a refusal", async ({ page }) => {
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
  await page.getByRole("button", { name: "Approve this Version" }).click();
  await expect(page.locator("main [role='alert']")).toBeVisible();
  await shot(page, "state-requested-failed");
});

/**
 * X.25 Part B: the two review modes. In Check UI, highlighting words (tablet
 * and up; a phone has no highlighting) offers Make a Comment and Delete This
 * beside the words. The comment box is beside what was picked from tablet up
 * and a sheet at the bottom on a phone.
 */
test("review modes: Check Functionality, the two buttons, and the comment box", async ({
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
    // The words are picked by script, as e2e/review.spec.ts does, and the
    // real mouse button is released in the frame.
    const words = frame.locator("main > *").nth(1).locator("p").first();
    await words.scrollIntoViewIfNeeded();
    const where = await words.boundingBox();
    if (!where) throw new Error("no words to pick");
    await page.mouse.move(where.x + 2, where.y + where.height / 2);
    await page.mouse.down();
    await words.evaluate((p: HTMLElement) => {
      const range = p.ownerDocument.createRange();
      range.selectNodeContents(p);
      const selection = p.ownerDocument.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await page.mouse.up();
    await expect(
      page.getByRole("button", { name: "Delete This" }),
    ).toBeVisible();
    await settled(page);
    await shotBox(page, "review-markup");
  }

  await page.getByRole("button", { name: "Comment on a Section" }).click();
  await expect(
    page.getByRole("button", { name: "Send Comment" }),
  ).toBeVisible();
  await settled(page);
  await shotBox(page, "review-box");
});
