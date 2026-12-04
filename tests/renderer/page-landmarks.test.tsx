import { afterEach, describe, expect, it } from "vitest";
import { MAIN_ID, planPage } from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { allFixturePages, editedSpec, fixtureSpec } from "./helpers";

/**
 * P2.9: the page-level accessibility baseline, checked on every page of every
 * valid fixture as the complete document the live site and the export serve:
 * the skip link, landmarks, heading order and tab order. Target sizes, focus
 * rings and contrast need a real browser (`e2e/a11y.spec.ts`) and the token
 * checker (`css-contrast.test.ts`).
 */
const sectionCss = readSectionCss();

function load(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  document.documentElement.lang = doc.documentElement.lang;
  document.head.innerHTML = doc.head.innerHTML;
  document.body.innerHTML = doc.body.innerHTML;
}

afterEach(() => {
  document.documentElement.removeAttribute("lang");
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

/** What a keyboard user can Tab to (jsdom has no layout: no visibility test). */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, video[controls], iframe, [tabindex]:not([tabindex="-1"])';

const headingLevels = () =>
  [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) =>
    Number(h.tagName[1]),
  );

describe.each(allFixturePages())(
  "fixture $fixture, page '$slug': page baseline",
  ({ fixture, slug }) => {
    const spec = fixtureSpec(fixture);
    const plan = planPage(spec, slug);
    const render = () =>
      load(
        renderPageHtml(spec, slug, { sectionCss, stylesheetHref: "site.css" }),
      );

    it("starts with a skip link to a <main> that can take focus", () => {
      render();
      const first = document.querySelector(FOCUSABLE);
      expect(first).toBe(document.body.firstElementChild);
      expect(first?.tagName).toBe("A");
      expect(first?.getAttribute("href")).toBe(`#${MAIN_ID}`);
      expect(first?.textContent).toBe("Skip to main content");
      const target = document.getElementById(MAIN_ID);
      expect(target?.tagName).toBe("MAIN");
      expect(target?.getAttribute("tabindex")).toBe("-1");
      expect(document.querySelectorAll(`[id="${MAIN_ID}"]`)).toHaveLength(1);
    });

    it("has the landmarks, each once and named where needed", () => {
      render();
      // banner: only a header that is a direct child of <body>.
      expect(document.querySelectorAll("body > header")).toHaveLength(
        plan.navigation.length > 0 ? 1 : 0,
      );
      expect(document.querySelectorAll("header")).toHaveLength(
        document.querySelectorAll("body > header").length +
          // The section headers are inside <section>, so not landmarks.
          document.querySelectorAll("section header").length,
      );
      expect(document.querySelectorAll("main")).toHaveLength(1);
      // contentinfo: the footer sections, after <main>, never inside it.
      const footers = [...document.querySelectorAll("footer")];
      expect(footers).toHaveLength(plan.footers.length);
      for (const footer of footers) {
        expect(footer.parentElement).toBe(document.body);
        expect(
          document.querySelector("main")!.compareDocumentPosition(footer) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      }
      // Every navigation has its own name.
      const names = [...document.querySelectorAll("nav")].map((nav) =>
        nav.getAttribute("aria-label"),
      );
      expect(names.every((name) => name && name.trim() !== "")).toBe(true);
      expect(new Set(names).size).toBe(names.length);
      if (plan.navigation.length > 0) expect(names).toContain("Main");
    });

    it("has one h1 where a hero or a post is, none otherwise, and no skipped level", () => {
      render();
      // A post's page (P8.4a) has no hero: the post's title is its h1.
      const hasH1 =
        plan.post !== null ||
        plan.main.some((section) => section.type === "hero");
      expect(document.querySelectorAll("h1")).toHaveLength(hasH1 ? 1 : 0);
      if (hasH1) {
        expect(document.querySelector("h1")?.closest("main")).not.toBeNull();
      }
      const levels = headingLevels();
      // A page without a hero starts at h2; the rest never jumps down by more than one.
      expect(levels[0] ?? 1).toBeLessThanOrEqual(hasH1 ? 1 : 2);
      levels.forEach((level, i) => {
        if (i > 0) expect(level).toBeLessThanOrEqual(levels[i - 1] + 1);
      });
    });

    it("has no positive tabindex, so Tab follows the page order", () => {
      render();
      const positive = [...document.querySelectorAll("[tabindex]")].filter(
        (el) => Number(el.getAttribute("tabindex")) > 0,
      );
      expect(positive).toEqual([]);
    });

    it("meets the best-practice landmark, skip-link and heading rules of axe", async () => {
      render();
      await expectNoA11yViolations(document.documentElement, {
        page: true,
        iframes: false,
        extraRules: [
          "bypass",
          "skip-link",
          "landmark-one-main",
          "landmark-no-duplicate-banner",
          "landmark-no-duplicate-contentinfo",
          "landmark-no-duplicate-main",
          "landmark-banner-is-top-level",
          "landmark-contentinfo-is-top-level",
          "landmark-main-is-top-level",
          "landmark-unique",
          "heading-order",
        ],
      });
    });
  },
);

describe("the skip link in other renderings", () => {
  it("is also first in a page without a header navigation", () => {
    const spec = editedSpec("valid-small", (raw) => {
      (raw as { navigation: { header: unknown[] } }).navigation.header = [];
    });
    load(renderPageHtml(spec, "", { sectionCss, stylesheetHref: "site.css" }));
    expect(document.querySelector("body > header")).toBeNull();
    expect(document.querySelector(FOCUSABLE)?.getAttribute("href")).toBe(
      `#${MAIN_ID}`,
    );
    expect(document.getElementById(MAIN_ID)?.tagName).toBe("MAIN");
  });

  it("is first in the export rendering, with relative links", () => {
    const spec = fixtureSpec("valid-studio");
    load(
      renderPageHtml(spec, "services", {
        sectionCss,
        stylesheetHref: "../site.css",
        links: "relative",
        fonts: "none",
      }),
    );
    expect(document.querySelector(FOCUSABLE)?.getAttribute("href")).toBe(
      `#${MAIN_ID}`,
    );
  });
});
