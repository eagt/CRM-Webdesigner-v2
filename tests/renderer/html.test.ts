import { ZodError } from "zod";
import { describe, expect, it } from "vitest";
import { siteCss, SITE_CSS, tokensToCss } from "@/renderer";
import {
  parseSiteSpec,
  renderPageHtml,
  renderSiteHtml,
  type HtmlOptions,
} from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { sectionStylesheets } from "@/sections";
import { FIRST_PARTY_DOMAINS, FIRST_PARTY_HOST_PATTERNS } from "@/spec";
import { at, allFixturePages, editedSpec, fixtureSpec } from "./helpers";
import { invalidFixture, validFixture } from "../spec/fixtures";

const sectionCss = readSectionCss();
const options: HtmlOptions = { sectionCss };
const studio = fixtureSpec("valid-studio");

describe("the section stylesheets", () => {
  it("are read in the order sectionStylesheets lists them, shared rules first", () => {
    expect(sectionCss).toHaveLength(sectionStylesheets.length);
    expect(sectionStylesheets[0]).toBe("shared/shared.css");
    expect(sectionCss[0]).toContain(".section-base");
    expect(sectionCss[1]).toContain(".hero");
  });
});

describe("siteCss", () => {
  it("is the token stylesheet, then the page rules, then the section files in order", () => {
    const css = siteCss(studio.design.tokens, sectionCss);
    const tokens = tokensToCss(studio.design.tokens);
    expect(css.startsWith(tokens)).toBe(true);
    const positions = [tokens, SITE_CSS, ...sectionCss].map((part) =>
      css.indexOf(part),
    );
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("uses only custom properties for colour, font and space in the page rules", () => {
    // The P2.6 check covers src/sections only; the page rules keep the same rule.
    expect(SITE_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(SITE_CSS).not.toMatch(/\b\d+(?:\.\d+)?(?:px|rem|em)\b(?<!\b[12]px)/);
    for (const [, value] of SITE_CSS.matchAll(/font-family:\s*([^;]+);/g)) {
      expect(value).toMatch(/^var\(--font-(?:heading|body)\)$/);
    }
  });

  it("never reaches another host (no url(), no @import)", () => {
    const css = siteCss(studio.design.tokens, sectionCss);
    expect(css).not.toMatch(/url\(|@import|https?:/);
  });

  it("refuses CSS that would close the style element", () => {
    expect(() =>
      siteCss(studio.design.tokens, ["a{}</style><script>"]),
    ).toThrow(RangeError);
    expect(() => siteCss(studio.design.tokens, ["</STYLE >"])).toThrow(
      RangeError,
    );
  });
});

describe("renderPageHtml", () => {
  const html = renderPageHtml(studio, "services", options);

  it("is a complete HTML document with the language, title and description", () => {
    expect(html.startsWith('<!DOCTYPE html><html lang="en-US">')).toBe(true);
    expect(html).toContain('<meta charSet="utf-8"/>');
    expect(html).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1"/>',
    );
    expect(html).toContain("<title>Services · Studio North</title>");
    expect(html).toContain(
      '<meta name="description" content="A small design studio for brands that want to be remembered."/>',
    );
  });

  it("has the social tags and the favicon", () => {
    expect(html).toContain(
      '<meta property="og:title" content="Services · Studio North"/>',
    );
    expect(html).toContain(
      '<meta property="og:image" content="https://assets.studio-north.example/og.jpg"/>',
    );
    expect(html).toContain(
      '<link rel="icon" href="https://assets.studio-north.example/icon.png"/>',
    );
  });

  it("writes the token stylesheet first, then the section stylesheets, in one style element", () => {
    const style = html.match(/<style>([\s\S]*?)<\/style>/);
    expect(style).not.toBeNull();
    const css = style![1];
    expect(css).toBe(siteCss(studio.design.tokens, sectionCss));
    expect(css.indexOf(":root {")).toBeLessThan(css.indexOf(".section-base"));
    // The CSS must reach the browser as written: no HTML escaping inside <style>
    // (the section files have quotes and `>` in places, e.g. content and selectors).
    expect(css).toContain("var(--color-text)");
    expect(css).not.toMatch(/&(?:gt|lt|amp|quot|#x?\d+);/);
    expect(html.match(/<style>/g)).toHaveLength(1);
  });

  it("links the Google fonts address for curated fonts", () => {
    expect(html).toContain(
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;700&amp;family=Inter:wght@400;700&amp;display=swap"/>',
    );
    expect(html).toContain(
      '<link rel="preconnect" href="https://fonts.googleapis.com"/>',
    );
  });

  it("makes no request to Google for the export form", () => {
    const exported = renderPageHtml(studio, "services", {
      ...options,
      fonts: "none",
      links: "relative",
    });
    expect(exported).not.toMatch(/googleapis|gstatic|google\.com/);
    expect(exported).not.toContain('rel="preconnect"');
  });

  it("can link to a stylesheet file instead of writing a style element", () => {
    const linked = renderPageHtml(studio, "services", {
      ...options,
      stylesheetHref: "../assets/site.css",
    });
    expect(linked).not.toContain("<style");
    expect(linked).toContain(
      '<link rel="stylesheet" href="../assets/site.css"/>',
    );
  });

  it("has the page's one h1, the main landmark and the footer landmark in order", () => {
    const home = renderPageHtml(studio, "", options);
    expect(home.match(/<h1[\s>]/g)).toHaveLength(1);
    const header = home.indexOf('<header class="site-header">');
    const main = home.indexOf('<main id="main"');
    const footer = home.indexOf("<footer");
    expect(header).toBeGreaterThan(0);
    expect(main).toBeGreaterThan(header);
    expect(footer).toBeGreaterThan(home.indexOf("</main>"));
  });

  it("marks the link to the current page and writes links under the base path", () => {
    const based = renderPageHtml(studio, "services", {
      ...options,
      basePath: "/dev/site/s",
    });
    expect(based).toContain(
      '<a class="site-header__link" href="/dev/site/s/services" aria-current="page">Services</a>',
    );
    expect(based).toContain('href="/dev/site/s/contact"');
  });

  it("leaves a hidden section out, unless asked", () => {
    const hiddenFooter = renderPageHtml(studio, "contact", options);
    expect(hiddenFooter).not.toContain("<footer");
    expect(
      renderPageHtml(studio, "contact", { ...options, includeHidden: true }),
    ).toContain("<footer");
  });

  it("draws every visible section of a page, the blog's post list too", () => {
    // Since P8.4a every type has a design, so no section is left out for
    // want of one; Visit holds the post list.
    const restaurant = fixtureSpec("valid-restaurant");
    const page = renderPageHtml(restaurant, "visit/find-us", options);
    expect(restaurant.pages[2].sections.map((s) => s.type)).toContain(
      "blogPost",
    );
    expect(page).toContain("<main");
    expect(page.match(/<section /g)).toHaveLength(
      restaurant.pages[2].sections.filter((s) => s.type !== "footer").length,
    );
  });

  it("is the same bytes every time (no clock, no randomness)", () => {
    for (const { fixture, slug } of allFixturePages()) {
      const spec = fixtureSpec(fixture);
      expect(renderPageHtml(spec, slug, options)).toBe(
        renderPageHtml(structuredClone(spec), slug, options),
      );
    }
  });

  it("does not depend on key order in the input", () => {
    const raw = validFixture("valid-studio");
    const reversed = JSON.parse(
      JSON.stringify(raw, (_k, v) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? Object.fromEntries(Object.entries(v).reverse())
          : v,
      ),
    );
    expect(renderPageHtml(reversed, "", options)).toBe(
      renderPageHtml(raw, "", options),
    );
  });

  it("escapes text from the spec (a hostile title or site name cannot add markup)", () => {
    const spec = editedSpec("valid-small", (raw) => {
      at(raw, "meta").name = `"><script>alert(1)</script>`;
      at(raw, "pages", 0).title = `</title><script>alert(2)</script>`;
      at(raw, "meta", "seo").description = `x"><img src=x onerror=alert(3)>`;
    });
    const out = renderPageHtml(spec, "", options);
    expect(out).not.toMatch(/<script>alert/);
    expect(out).not.toContain("<img src=x");
    expect(out).toContain("&lt;/title&gt;&lt;script&gt;");
  });
});

describe("the boundary: renderPageHtml takes what it is given and validates it", () => {
  it("parses a plain JSON spec", () => {
    expect(parseSiteSpec(validFixture("valid-small")).meta.name).toBe(
      "Acme Bakery",
    );
    expect(renderPageHtml(validFixture("valid-small"), "", options)).toContain(
      "<h1",
    );
  });

  it.each([
    "bad-variant",
    "dangling-page-reference",
    "unknown-key",
    "bad-font-family",
  ])("rejects the invalid fixture %s", (name) => {
    expect(() => renderPageHtml(invalidFixture(name), "", options)).toThrow(
      ZodError,
    );
    expect(() => renderSiteHtml(invalidFixture(name), options)).toThrow(
      ZodError,
    );
  });

  it.each([null, undefined, 42, "spec", [], {}])("rejects %j", (input) => {
    expect(() => renderPageHtml(input, "", options)).toThrow(ZodError);
  });

  it("throws for a page that does not exist", () => {
    expect(() => renderPageHtml(studio, "nope", options)).toThrow(RangeError);
  });
});

describe("renderSiteHtml", () => {
  it("renders every page with its export file name, in spec order, then the posts' pages", () => {
    const pages = renderSiteHtml(validFixture("valid-restaurant"), {
      ...options,
      links: "relative",
      fonts: "none",
    });
    expect(pages.map((p) => [p.slug, p.filePath])).toEqual([
      ["", "index.html"],
      ["menu", "menu/index.html"],
      ["visit/find-us", "visit/find-us/index.html"],
      // P8.4a: the published posts of the blog on "Find us", newest first.
      ["visit/find-us/summer-menu", "visit/find-us/summer-menu/index.html"],
      ["visit/find-us/new-oven", "visit/find-us/new-oven/index.html"],
    ]);
    for (const page of pages) expect(page.html).toMatch(/^<!DOCTYPE html>/);
  });
});

// ---------------------------------------------------------------------------
// Every valid fixture: static, and nothing of ours on the page
// ---------------------------------------------------------------------------

const urlsIn = (html: string): string[] =>
  [...html.matchAll(/\b(?:href|src|action|poster|srcset|data)="([^"]*)"/g)].map(
    (m) => m[1].replaceAll("&amp;", "&"),
  );

const isOurs = (host: string): boolean =>
  FIRST_PARTY_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`)) ||
  FIRST_PARTY_HOST_PATTERNS.some((p) => p.test(host));

describe.each(allFixturePages())(
  "fixture $fixture, page '$slug'",
  ({ fixture, slug }) => {
    const spec = fixtureSpec(fixture);

    it("renders with no address, src or form action on one of our domains", () => {
      for (const options2 of [
        { ...options, links: "root" as const },
        { ...options, links: "relative" as const, fonts: "none" as const },
      ]) {
        const html = renderPageHtml(spec, slug, options2);
        for (const url of urlsIn(html)) {
          if (!/^https?:\/\//.test(url)) continue;
          expect(isOurs(new URL(url).hostname), url).toBe(false);
        }
      }
    });

    it("posts its forms only to the third-party endpoints of the spec", () => {
      const html = renderPageHtml(spec, slug, options);
      const endpoints = new Set(spec.forms.map((f) => f.endpoint));
      const actions = [...html.matchAll(/<form[^>]*\baction="([^"]*)"/g)].map(
        (m) => m[1].replaceAll("&amp;", "&"),
      );
      for (const action of actions)
        expect(endpoints.has(action), action).toBe(true);
    });

    it("writes page links relative to the page in the export form", () => {
      const html = renderPageHtml(spec, slug, {
        ...options,
        links: "relative",
        fonts: "none",
      });
      const nav =
        html.match(/<nav aria-label="Main">[\s\S]*?<\/nav>/)?.[0] ?? "";
      for (const href of [...nav.matchAll(/href="([^"]*)"/g)].map(
        (m) => m[1],
      )) {
        expect(href.startsWith("/"), href).toBe(false);
      }
    });
  },
);
