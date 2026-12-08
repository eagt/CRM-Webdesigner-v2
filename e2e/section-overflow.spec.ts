import { expect, test, type Page } from "@playwright/test";
import { loadFixture } from "@/app/(site)/dev/site/fixtures";
import { loadVariants } from "@/app/(site)/dev/site/variants";
import { siteSlugs } from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import type { SiteSpec } from "@/spec";

/**
 * No section may widen its page, or squeeze its text away, when its pictures
 * are large. Real photos have a natural size; the screenshot tests' stand-ins
 * have none, so they cannot show this. Here every picture is 3000 x 2000.
 */

const WIDTHS = [320, 390, 768, 1024, 1280, 1920];

const PHOTO =
  `<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="2000">` +
  `<rect width="3000" height="2000" fill="#765"/></svg>`;

const SITES: [string, SiteSpec][] = [
  ["variants", loadVariants()],
  ["valid-restaurant", loadFixture("valid-restaurant")!],
  ["valid-studio", loadFixture("valid-studio")!],
];

const ORIGIN = "http://overflow.test";
const sectionCss = readSectionCss();

async function serve(page: Page, html: () => string) {
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.resourceType() === "document") {
      return route.fulfill({ contentType: "text/html", body: html() });
    }
    return request.resourceType() === "image"
      ? route.fulfill({ contentType: "image/svg+xml", body: PHOTO })
      : route.abort();
  });
}

for (const [name, spec] of SITES) {
  test(`${name}: large pictures never widen a page or squeeze its text`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    let html = "";
    await serve(page, () => html);
    const problems: string[] = [];
    for (const slug of siteSlugs(spec)) {
      html = renderPageHtml(spec, slug, { sectionCss });
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${ORIGIN}/`);
        await page.evaluate(async () => {
          for (const image of document.images) image.loading = "eager";
          await Promise.all(
            [...document.images].map((image) => image.decode().catch(() => {})),
          );
        });
        const found = await page.evaluate(() => {
          const out: string[] = [];
          const root = document.documentElement;
          const extra = root.scrollWidth - root.clientWidth;
          if (extra > 0) out.push(`scrolls sideways by ${extra}px`);
          // A heading or paragraph with real words, but only a few letters wide.
          for (const el of document.querySelectorAll("h1, h2, h3, p")) {
            const box = el.getBoundingClientRect();
            const words = el.textContent?.trim() ?? "";
            if (box.height > 0 && words.length > 15 && box.width < 40) {
              out.push(
                `"${words.slice(0, 30)}" is ${Math.round(box.width)}px wide`,
              );
            }
          }
          return out;
        });
        problems.push(
          ...found.map((what) => `/${slug} at ${width}px: ${what}`),
        );
      }
    }
    expect(problems).toEqual([]);
  });
}
