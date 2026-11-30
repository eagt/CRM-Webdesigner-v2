import { expect, test, type Page } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";
import { settled } from "./preview-frame";

/**
 * P5.1a: the editor's links (answers, account, Sign out) at every width, in
 * the three states that differ: nothing unsaved, an unsaved change (the note
 * that it is kept as a draft), and a draft that cannot be kept (the warning).
 * Fixed data on `/dev/editor/links/<state>` with fake hosts (no server, no
 * sign-in). The fixed editor's own screenshots (`editor.spec.ts`) are not
 * touched: it has no links. The page shown is Contact, where nothing in the
 * preview loads late. Stable by construction like `editor.spec.ts`.
 */

const pagesNav = (page: Page) =>
  page.getByRole("navigation", { name: "Pages" });
const sectionsRegion = (page: Page) =>
  page.getByRole("region", { name: /^Sections on/ });

/** A 1x1 transparent PNG, served from memory. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

async function open(page: Page, state: "working" | "blocked") {
  const attempts = await blockOtherHosts(page);
  // A refused image's broken box can change size after it is "complete", which
  // moved the preview by up to 15px at a random time. Answer the fixture's
  // images with a local pixel instead (still recorded, still never fetched).
  // Routes added later win, so other requests (fonts, the video) stay refused.
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    (route) => {
      if (route.request().resourceType() !== "image") return route.fallback();
      attempts.push(route.request().url());
      return route.fulfill({ contentType: "image/png", body: PIXEL });
    },
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/dev/editor/links/${state}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Editing Studio North" }),
  ).toBeVisible();
  await expect(page.frameLocator("iframe").getByRole("main")).toBeVisible();
  return attempts;
}

const shot = async (page: Page, name: string) => {
  await settled(page);
  await expect(page).toHaveScreenshot(`editor-links-${name}.png`, {
    fullPage: true,
  });
};

async function openContact(page: Page, state: "working" | "blocked") {
  await open(page, state);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await expect(
    page
      .frameLocator('iframe[title="Preview of the Contact page"]')
      .getByRole("main"),
  ).toBeVisible();
  await sectionsRegion(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
}

test("links with nothing unsaved", async ({ page }) => {
  await openContact(page, "working");
  await shot(page, "clean");
});

test("links with an unsaved change: it is kept as a draft", async ({
  page,
}) => {
  await openContact(page, "working");
  await sectionsRegion(page)
    .getByRole("button", { name: "Add Services" })
    .click();
  await expect(
    page.getByText(/kept as a draft on this device when you leave/),
  ).toBeVisible();
  // The draft is written after a pause (`AUTOSAVE_DELAY_MS`), and the status
  // line then gains "Draft kept on this device.", a line longer on a phone: a
  // shot taken before it was another picture, at random.
  await expect(page.getByText("Draft kept on this device.")).toBeVisible();
  await shot(page, "unsaved");
});

test("a link used when the draft cannot be kept: the warning, and the person stays", async ({
  page,
}) => {
  await openContact(page, "blocked");
  await sectionsRegion(page)
    .getByRole("button", { name: "Add Services" })
    .click();
  await page.getByRole("link", { name: "Account" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "stay here" }),
  ).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  // The status line says so too, once the autosave pause is over (as above).
  await expect(
    page.getByText(
      "The draft could not be kept on this device, so a reload would lose these changes.",
    ),
  ).toBeVisible();
  await shot(page, "not-kept");
});
