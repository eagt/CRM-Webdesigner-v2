import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * P2.9: the accessibility baseline in a real browser, on every page of every
 * fixture rendered at `/dev/site/<fixture>/<slug>`, at 320, 390 and 1280px:
 *
 * - no horizontal scroll (WCAG 1.4.10 Reflow);
 * - every interactive element is at least 44x44 CSS px (our bar; WCAG 2.5.8 AA
 *   asks for 24). Exceptions: a native checkbox is 24px with a 44px-high label
 *   that toggles it; the controls of an embedded video or frame belong to the
 *   browser or the provider and are not measured;
 * - the keyboard: the skip link is the first Tab stop, visible, and moves focus
 *   to `<main>`; Tab visits every focusable element in page order; each shows a
 *   2px outline in the primary colour (`:focus-visible`, WCAG 2.4.7).
 *
 * Contrast needs the token checker (`tests/renderer/css-contrast.test.ts`): the
 * text of the hero `background` variant sits on a panel that is opaque, so it
 * does not depend on the photo.
 */

const FIXTURES = join(process.cwd(), "tests", "fixtures", "spec");

interface FixturePage {
  fixture: string;
  slug: string;
  primary: string;
}

const pages: FixturePage[] = readdirSync(FIXTURES)
  .filter((file) => /^valid-[a-z0-9-]+\.json$/.test(file))
  .sort()
  .flatMap((file) => {
    const spec = JSON.parse(readFileSync(join(FIXTURES, file), "utf8"));
    return (spec.pages as { slug: string }[]).map((page) => ({
      fixture: file.replace(/\.json$/, ""),
      slug: page.slug,
      primary: spec.design.tokens.colors.primary as string,
    }));
  });

const WIDTHS = [320, 390, 1280];
const HEIGHT = 800;

const addressOf = ({ fixture, slug }: FixturePage) =>
  `/dev/site/${fixture}${slug ? `/${slug}` : ""}`;

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

/**
 * Open a page with nothing from other hosts (fonts, photos, video frames): the
 * checks are about our markup and CSS, and must give the same answer offline.
 * Embedded frames and videos are hidden for the keyboard walk (their inside is
 * not ours), and are skipped by the size check.
 */
async function open(page: Page, target: FixturePage) {
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    (route) => route.abort(),
  );
  await page.goto(addressOf(target));
}

/** Elements a keyboard or a finger can use. */
const INTERACTIVE =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, video[controls], iframe, [tabindex]:not([tabindex="-1"])';

for (const width of WIDTHS) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: HEIGHT } });

    for (const target of pages) {
      const name = `${target.fixture} /${target.slug}`;

      test(`${name}: no horizontal scroll`, async ({ page }) => {
        await open(page, target);
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
      });

      test(`${name}: targets are at least 44x44`, async ({ page }) => {
        await open(page, target);
        const offenders = await page.evaluate((selector) => {
          const small: string[] = [];
          const describe = (el: Element) =>
            `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(" ")[0]}` : ""} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
          for (const el of document.querySelectorAll(selector)) {
            // Embedded media: the player's own controls are not ours.
            if (el.matches("video, iframe")) continue;
            if (!(el as HTMLElement).checkVisibility()) continue;
            let box = el.getBoundingClientRect();
            if (el instanceof HTMLInputElement && el.type === "checkbox") {
              // A 24px box (WCAG 2.5.8 minimum) whose label also toggles it.
              if (box.width < 24 || box.height < 24) small.push(describe(el));
              const label = el.labels?.[0];
              if (!label) {
                small.push(`${describe(el)} has no label`);
                continue;
              }
              box = label.getBoundingClientRect();
            }
            if (box.width < 43.99 || box.height < 43.99) {
              small.push(
                `${describe(el)}: ${box.width.toFixed(1)}x${box.height.toFixed(1)}`,
              );
            }
          }
          return small;
        }, INTERACTIVE);
        expect(offenders).toEqual([]);
      });

      test(`${name}: skip link first, visible, moves focus to main`, async ({
        page,
      }) => {
        await open(page, target);
        const skip = page.locator("a.skip-link");
        // Off the top of the screen until it has focus.
        expect(
          (await skip.boundingBox())!.y + (await skip.boundingBox())!.height,
        ).toBeLessThanOrEqual(0);
        await page.keyboard.press("Tab");
        await expect(skip).toBeFocused();
        const box = (await skip.boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.height).toBeGreaterThanOrEqual(44);
        await page.keyboard.press("Enter");
        await expect(page.locator("main#main")).toBeFocused();
        await expect(page).toHaveURL(/#main$/);
        // The next Tab goes into the content, not back to the skip link.
        await page.keyboard.press("Tab");
        await expect(skip).not.toBeFocused();
      });

      test(`${name}: Tab visits every control in page order, each with a visible focus ring`, async ({
        page,
      }) => {
        await open(page, target);
        // `!important`: an embed's own class rule (`.section-visual__frame`)
        // would otherwise win over a plain element selector (seen once the
        // restaurant's YouTube testimonial was drawn, P8.1b).
        await page.addStyleTag({
          content: "video, iframe { display: none !important; }",
        });
        // Number the controls in document order, then walk the page with Tab.
        const count = await page.evaluate((selector) => {
          const all = [...document.querySelectorAll(selector)].filter((el) =>
            (el as HTMLElement).checkVisibility(),
          );
          all.forEach((el, i) => el.setAttribute("data-a11y-i", String(i)));
          return all.length;
        }, INTERACTIVE);
        expect(count).toBeGreaterThan(1);

        for (let i = 0; i < count; i++) {
          await page.keyboard.press("Tab");
          const state = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement;
            const style = getComputedStyle(el);
            return {
              index: el.getAttribute("data-a11y-i"),
              focusVisible: el.matches(":focus-visible"),
              outlineStyle: style.outlineStyle,
              outlineWidth: parseFloat(style.outlineWidth),
              outlineColor: style.outlineColor,
              text: (el.textContent ?? "").trim().slice(0, 30),
            };
          });
          expect(state.index, `stop ${i} ("${state.text}")`).toBe(String(i));
          expect(state.focusVisible, `stop ${i} is :focus-visible`).toBe(true);
          expect(state.outlineStyle, `stop ${i} outline`).toBe("solid");
          expect(
            state.outlineWidth,
            `stop ${i} outline width`,
          ).toBeGreaterThanOrEqual(2);
          expect(state.outlineColor, `stop ${i} outline colour`).toBe(
            rgb(target.primary),
          );
        }
      });
    }
  });
}
