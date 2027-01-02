import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Waits until React has attached its handlers to the element.
 *
 * The server sends the HTML first, and `page.goto` can return before the
 * browser has hydrated it. In that gap a button looks ready, can take focus,
 * and still ignores a key press or a click (X.36). Focus and visibility checks
 * pass in that gap, so they are not enough before the first interaction.
 * React stores its props on the DOM node once it owns it.
 */
export async function hydrated(target: Locator) {
  await expect
    .poll(
      () =>
        target.evaluate((el) =>
          Object.keys(el).some((key) => key.startsWith("__reactProps$")),
        ),
      { message: "React has not hydrated the element yet" },
    )
    .toBe(true);
}

/**
 * Waits until no animation that will end is still running, so a measurement
 * (axe colour contrast) does not read a half-faded colour. The menu fades in
 * with a CSS animation; `transition: none` does not stop that (X.36).
 * Animations that never end (a spinner) are ignored.
 */
export async function animationsFinished(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document
              .getAnimations()
              .filter(
                (a) =>
                  a.playState === "running" &&
                  a.effect?.getComputedTiming().iterations !== Infinity,
              ).length,
        ),
      { message: "an animation is still running" },
    )
    .toBe(0);
}
