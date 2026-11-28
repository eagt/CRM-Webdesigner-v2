import { expect, test, type Page } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";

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

/**
 * The preview has stopped moving: its images have all finished
 * (loaded), the selected section is scrolled to the top again (the editor did
 * it while the page was still shorter), and it is where it was 150ms ago. Late layout changes of a few pixels would otherwise make a shot flaky.
 */
async function settled(page: Page) {
  const frame = page.frameLocator("iframe").locator("body");
  let previous: string | null = null;
  await expect
    .poll(
      async () => {
        const now = await frame.evaluate((body) => {
          const doc = body.ownerDocument;
          if (!Array.from(doc.images).every((i) => i.complete)) return "";
          const marked = doc.querySelector("[data-editor-selected]");
          // The editor scrolled before the images were in (they can grow
          // it later), so the scroll may have been cut short: do it again.
          // Scroll the frame's own window only: scrollIntoView could also
          // scroll the editor page around it.
          const win = doc.defaultView;
          if (!win) return "";
          win.scrollTo(
            0,
            marked
              ? Math.round(marked.getBoundingClientRect().top + win.scrollY)
              : 0,
          );
          return `${Math.round((marked ?? doc.body).getBoundingClientRect().top)}:${doc.body.scrollHeight}`;
        });
        const same = now !== "" && now === previous;
        previous = now;
        return same;
      },
      { intervals: [150], timeout: 10_000 },
    )
    .toBe(true);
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
  await shot(page, "not-kept");
});
