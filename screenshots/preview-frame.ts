import { expect, type Page } from "@playwright/test";

/**
 * Shared by the editor screenshot specs (`editor`, `editor-rights`,
 * `editor-links`): make the editor and its preview frame hold still before a
 * shot. Three things are done to the page, and then the frame is waited for.
 *
 * **1. Optical sizing is switched off (P6.7).** The fonts are the system fonts
 * (the web fonts are refused). On macOS that is SF, a variable font with an
 * optical-size axis, and the preview's fluid type gives sizes such as
 * 18.7101px. In about one load in twenty Chrome shaped that text as if it were
 * 18.7px (Chrome's own report named the font instance `opsz 18.7` and not
 * `opsz 18.7101`, and it keeps that one for the life of the page). Every glyph
 * advance moves by a few hundredths of a pixel, so the text lands on other
 * sub-pixel positions, and a line that was nearly full can wrap: another
 * picture of the same page, with identical layout numbers. With
 * `font-optical-sizing: none` the font is the plain `.SFNS-Regular` and 200
 * loads in a row gave the same picture. It is set on the page and on the
 * frame's root on every poll, so a frame the editor reloads (an edit) is
 * covered too. Linux has no variable system font here, so nothing changes
 * there.
 *
 * **2. The page keeps rendering (P6.7).** From 64rem up, a full-page capture
 * of an idle page scrolled the preview frame by 171px (or a multiple of it) in
 * about 7 shots in 100, and left it there: the same page, drawn further down.
 * Only the captures that need Chrome's "beyond the viewport" mode do it, and a
 * page that is producing frames did not do it in 210 runs. A `requestAnimationFrame`
 * loop that does nothing keeps it producing frames. Why an idle page is
 * scrolled is not known (it is inside Chrome).
 *
 * **3. The preview's video is hidden (P6.7).** The fixture's hero video points
 * to `/media/showreel.mp4`, which the app does not serve (a localhost address,
 * so the host block does not stop it), and Chrome draws its own loading
 * spinner on it at random moments: two shots a moment apart differed by about
 * 490px, only in the video's box. Removing the `<source>` or waiting for
 * `networkState` did not stop it. `visibility: hidden` keeps the box (the
 * layout is the same) and paints nothing. A Playwright `mask` was tried first
 * and rejected: where the box runs past the frame's rounded bottom corners
 * (390px, rights), the overlay's corner pixels flickered between captures.
 *
 * **Then the frame is waited for:**
 *
 * - its images have all finished (loaded);
 * - the selected section is scrolled to the top again (the editor did it while
 *   the page was still shorter, and images can grow it later);
 * - it is where it was 150ms ago, in position and page height.
 *
 * Late layout changes of a few pixels would otherwise make a shot flaky.
 */
export async function settled(page: Page) {
  await page.evaluate(() => {
    const win = window as Window & { keepRendering?: boolean };
    document.documentElement.style.setProperty("font-optical-sizing", "none");
    if (win.keepRendering) return;
    win.keepRendering = true;
    const tick = () => requestAnimationFrame(tick);
    tick();
  });
  const frame = page.frameLocator("iframe").locator("body");
  let previous: string | null = null;
  await expect
    .poll(
      async () => {
        const now = await frame.evaluate((body) => {
          const doc = body.ownerDocument;
          doc.documentElement.style.setProperty("font-optical-sizing", "none");
          if (!doc.getElementById("screenshot-hide-video")) {
            const style = doc.createElement("style");
            style.id = "screenshot-hide-video";
            style.textContent = "video { visibility: hidden !important; }";
            doc.head.append(style);
          }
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
