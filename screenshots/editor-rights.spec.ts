import { expect, test, type Page } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";
import { settled } from "./preview-frame";

/**
 * P5.7: the editor for people who may not use all of it, at every width: a
 * team member limited to the first section (on that section, and on another one
 * that is closed to them) and a client, who can only look. Fixed data on
 * `/dev/editor/rights/<state>`, no server and no sign-in. The editor with
 * everything open (`editor.spec.ts`) is not touched. The Contact page is shown
 * where nothing in the preview loads late. Stable by construction like
 * `editor.spec.ts`.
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

async function open(page: Page, state: "limited" | "client") {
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
  await page.goto(`/dev/editor/rights/${state}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Editing Studio North" }),
  ).toBeVisible();
  await expect(page.frameLocator("iframe").getByRole("main")).toBeVisible();
  return attempts;
}

const shot = async (page: Page, name: string) => {
  await settled(page);
  await expect(page).toHaveScreenshot(`editor-rights-${name}.png`, {
    fullPage: true,
  });
};

async function openContact(page: Page, state: "limited" | "client") {
  await open(page, state);
  await pagesNav(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await expect(
    page
      .frameLocator('iframe[title="Preview of the Contact page"]')
      .getByRole("main"),
  ).toBeVisible();
}

test("a team member on a section that is theirs", async ({ page }) => {
  await open(page, "limited");
  await shot(page, "limited-own-section");
});

test("a team member on a section that is not theirs: closed, with the reason", async ({
  page,
}) => {
  await openContact(page, "limited");
  await sectionsRegion(page)
    .getByRole("button", { name: /^Contact/ })
    .click();
  await expect(
    page.getByText(/You may change only some sections of this site, and this/),
  ).toBeVisible();
  await shot(page, "limited-other-section");
});

test("a client: everything can be looked at, nothing changed", async ({
  page,
}) => {
  await openContact(page, "client");
  await expect(page.getByRole("note")).toContainText("clients cannot edit");
  await shot(page, "client");
});
