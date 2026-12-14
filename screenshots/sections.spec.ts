import { expect, test, type Page } from "@playwright/test";
import { implementedSectionTypes } from "../src/sections";
import { sectionVariants, siteSpecSchema } from "../src/spec";
import { TEMPLATE_FIXTURES } from "../src/app/(site)/dev/site/essential-site";
import {
  loadStyledSite,
  STYLED_FIXTURE,
} from "../src/app/(site)/dev/site/styled-site";
import {
  loadOnePageSite,
  ONE_PAGE_FIXTURE,
} from "../src/app/(site)/dev/site/one-page-site";
import {
  DARK_LOGO_FIXTURE,
  DARK_LOGO_URLS,
  loadDarkLogoSite,
} from "../src/app/(site)/dev/site/dark-logo-site";
import { pageSlugs, siteSlugs } from "../src/renderer";
import { renderPageHtml } from "../src/renderer/html";
import { readSectionCss } from "../src/renderer/section-css";
import {
  loadVariants,
  VARIANTS_FIXTURE,
} from "../src/app/(site)/dev/site/variants";

/**
 * P2.10: every section variant, at every width (one Playwright project each,
 * `screenshots/widths.ts`).
 *
 * - `variants`: one page per variant at `/dev/site/variants/<type>-<variant>`,
 *   with deliberately awkward content (a 31-letter word in the heading, long
 *   button labels, seven cards, a portrait photo, a contact section with and
 *   without a form). The pages come from `variants.ts`; this file checks that
 *   no implemented variant is missing.
 * - `fixtures`: the home page of each valid fixture, as a real site would look:
 *   header, hero, the rest of the page and the footer. `valid-restaurant` also
 *   has `fluid: false` with an 18px body and a 1.333 ratio, so its biggest
 *   heading is the largest step the type scale can produce at 320px.
 * - `template-<id>`: the home page of a questionnaire site built with each
 *   template (P3.5, P10.1): its palette (no brand colour), corners, shadows, type
 *   scale and section order, as the generation flow makes them.
 * - `styled-themes` (P3.20a): styled sections and words on a site with a dark
 *   theme, in the light theme and in the dark one (the device's preference,
 *   with no saved choice). Drawn by `renderPageHtml` (as the export does) and
 *   served from a route of the test: the dev site cannot draw styled words.
 * - `one-page` (P3.20c): the studio site as one page (P3.18), whole, and with
 *   one group shown after a click on the menu. Served the same way: the menu
 *   needs the page's script.
 * - `dark-logo` (P3.21): the header of a site with a logo for each theme, in
 *   the light theme and in the dark one (the device's preference). Served the
 *   same way; the two logos are fixed pictures of their own, dark ink and
 *   white, so each theme's shot shows which one is drawn.
 *
 * Stable by construction: the page is served by our own production build and
 * nothing else is reachable. Requests to other hosts (Google Fonts, photos,
 * video frames) are cut off, so text is set in the stack the CSS falls back to
 * and a photo is a generated picture. Animations are off (Playwright), reduced
 * motion is on, and embedded video and frames are masked (their pixels are the
 * browser's or a provider's).
 */

/** Page addresses on the dev site. */
const FIXTURE_HOMES = ["valid-restaurant", "valid-small", "valid-studio"];

/** `/dev/site/variants/<slug>` for every page of the variants site. */
const variantSlugs = loadVariants().pages.map((page) => page.slug);

/**
 * The variants blog's pages besides the list (P8.4a, P8.4b, P8.8): the list's
 * second page (one post per page), the category's pages, then each published
 * post's page.
 */
const postSlugs = siteSlugs(loadVariants()).filter(
  (slug) => !pageSlugs(loadVariants()).includes(slug),
);

/** A type's name in a page slug: lowercase words (`blogPost` is `blog-post`). */
const slugOfType = (type: string) =>
  type.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** A photo stand-in: a fixed picture whose colour depends only on the address. */
function placeholder(address: string): string {
  let hue = 0;
  for (const char of address) hue = (hue * 31 + char.charCodeAt(0)) % 360;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000">` +
    `<rect width="1600" height="1000" fill="hsl(${hue} 30% 55%)"/>` +
    `<path d="M0 1000 L560 380 L900 720 L1180 500 L1600 1000 Z" fill="hsl(${hue} 30% 40%)"/>` +
    `<circle cx="1220" cy="240" r="110" fill="hsl(${hue} 40% 80%)"/>` +
    `</svg>`
  );
}

async function openStable(page: Page, address: string) {
  await page.route(
    (url) =>
      (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") ||
      url.pathname.startsWith("/media/"),
    (route) =>
      route.request().resourceType() === "image"
        ? route.fulfill({
            contentType: "image/svg+xml",
            body: placeholder(route.request().url()),
          })
        : route.abort(),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(address);
  // Photos below the fold are `loading="lazy"` and a full-page screenshot does
  // not scroll: load them now and wait until they are drawn.
  await page.evaluate(async () => {
    const images = [...document.images];
    for (const image of images) image.loading = "eager";
    await Promise.all(
      images.map((image) => image.decode().catch(() => undefined)),
    );
    await document.fonts.ready;
  });
}

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: true,
    mask: [page.locator("iframe, video")],
  });

test("the variants site has a page for every implemented section variant", () => {
  const implemented = implementedSectionTypes.flatMap((type) =>
    sectionVariants[type].map((v) => `${slugOfType(type)}-${v}`),
  );
  for (const slug of implemented) expect(variantSlugs).toContain(slug);
});

for (const slug of variantSlugs) {
  test(`variant ${slug}`, async ({ page }) => {
    await openStable(page, `/dev/site/${VARIANTS_FIXTURE}/${slug}`);
    await shot(page, `variant-${slug}`);
  });
}

test("the variants blog has a second list page, a category's two pages and a page for each published post, none for the draft or its category", () => {
  expect(postSlugs).toEqual([
    "blog-post-default/page/2",
    // P8.8: "Process" has both published posts; "News" only the draft.
    "blog-post-default/category/process",
    "blog-post-default/category/process/page/2",
    "blog-post-default/a-rebrand-in-three-stages",
    "blog-post-default/we-moved",
  ]);
});

for (const slug of postSlugs) {
  test(`blog page ${slug}`, async ({ page }) => {
    await openStable(page, `/dev/site/${VARIANTS_FIXTURE}/${slug}`);
    await shot(page, `post-${slug.replaceAll("/", "-")}`);
  });
}

for (const fixture of FIXTURE_HOMES) {
  test(`fixture ${fixture}`, async ({ page }) => {
    await openStable(page, `/dev/site/${fixture}`);
    await shot(page, `fixture-${fixture}`);
  });
}

// P3.5, P10.1: one page per template (the questionnaire site it builds).
for (const fixture of TEMPLATE_FIXTURES) {
  test(fixture.replace("-", " "), async ({ page }) => {
    await openStable(page, `/dev/site/${fixture}`);
    await shot(page, fixture);
  });
}

const STYLED_HTML = renderPageHtml(loadStyledSite(), "", {
  sectionCss: readSectionCss(),
});

for (const theme of ["light", "dark"] as const) {
  test(`styled sections and words, ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.route("**/styled-themes-test", (route) =>
      route.fulfill({ contentType: "text/html", body: STYLED_HTML }),
    );
    await openStable(page, "/styled-themes-test");
    await shot(page, `${STYLED_FIXTURE}-${theme}`);
  });
}

const ONE_PAGE_HTML = renderPageHtml(loadOnePageSite(), "", {
  sectionCss: readSectionCss(),
});

test("one-page site, whole", async ({ page }) => {
  await page.route("**/one-page-test", (route) =>
    route.fulfill({ contentType: "text/html", body: ONE_PAGE_HTML }),
  );
  await openStable(page, "/one-page-test");
  await shot(page, `${ONE_PAGE_FIXTURE}-whole`);
});

test("one-page site, one group shown from the menu", async ({ page }) => {
  await page.route("**/one-page-test", (route) =>
    route.fulfill({ contentType: "text/html", body: ONE_PAGE_HTML }),
  );
  await openStable(page, "/one-page-test");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Services" })
    .click();
  await expect(page.locator("main")).toHaveAttribute("data-single", "");
  await shot(page, `${ONE_PAGE_FIXTURE}-group`);
});

const DARK_LOGO_HTML = renderPageHtml(loadDarkLogoSite(), "", {
  sectionCss: readSectionCss(),
});

/** A stand-in logo: a word mark in one colour on a transparent background. */
const logoPicture = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 160">` +
  `<circle cx="80" cy="80" r="56" fill="none" stroke="${fill}" stroke-width="16"/>` +
  `<rect x="170" y="52" width="270" height="56" rx="12" fill="${fill}"/>` +
  `</svg>`;

for (const theme of ["light", "dark"] as const) {
  test(`header with a dark-theme logo, ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.route("**/dark-logo-test", (route) =>
      route.fulfill({ contentType: "text/html", body: DARK_LOGO_HTML }),
    );
    await openStable(page, "/dark-logo-test");
    // After openStable's own handler, so this one answers the two logos.
    await page.route("https://images.studionorth.example/**", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: logoPicture(
          route.request().url() === DARK_LOGO_URLS.dark ? "#ffffff" : "#1f2937",
        ),
      }),
    );
    await page.reload();
    await page.evaluate(async () => {
      await Promise.all(
        [...document.images].map((image) => image.decode().catch(() => {})),
      );
    });
    await expect(page.locator(".site-header")).toHaveScreenshot(
      `${DARK_LOGO_FIXTURE}-header-${theme}.png`,
    );
  });
}

/**
 * X.14: a header with its own style (colours, font, large text, tall, lined up
 * with the sections, sticky), in both themes. One with only a text size and a
 * short height shows the site's own colours following the theme.
 */
const headerSite = (header: object) => {
  const spec = loadStyledSite();
  return renderPageHtml(
    siteSpecSchema.parse({
      ...spec,
      meta: { ...spec.meta, stickyHeader: true },
      design: { ...spec.design, navbar: header },
    }),
    "",
    { sectionCss: readSectionCss() },
  );
};

const HEADERS = {
  own: headerSite({
    backgroundColor: "#102a43",
    textColor: "#ffffff",
    font: { family: "Lora", source: "google" },
    textSize: "lg",
    height: "tall",
    width: "content",
  }),
  short: headerSite({ textSize: "sm", height: "short" }),
};

for (const [name, html] of Object.entries(HEADERS)) {
  for (const theme of ["light", "dark"] as const) {
    test(`header style ${name}, ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.route("**/header-style-test", (route) =>
        route.fulfill({ contentType: "text/html", body: html }),
      );
      await openStable(page, "/header-style-test");
      await expect(page.locator(".site-header")).toHaveScreenshot(
        `header-style-${name}-${theme}.png`,
      );
    });
  }
}
