import { afterEach, describe, expect, it } from "vitest";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { allFixturePages, fixtureSpec } from "./helpers";

/**
 * Every page of every valid fixture, rendered as the complete HTML document the
 * live site and the export serve, loaded into jsdom and checked with axe as a
 * whole page (landmarks, one h1, document title, language). Colour contrast and
 * layout need a real browser: the screenshot pass (P2.10) and the token contrast
 * checker (P2.3) cover them; the global baseline is P2.9.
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

describe.each(allFixturePages())(
  "fixture $fixture, page '$slug', as a document",
  ({ fixture, slug }) => {
    const spec = fixtureSpec(fixture);

    it.each([
      ["live site", { links: "root" as const }],
      ["export", { links: "relative" as const, fonts: "none" as const }],
    ])("has no axe violations (%s)", async (_name, extra) => {
      // The stylesheet is linked, not inline: jsdom would try to parse every rule.
      load(
        renderPageHtml(spec, slug, {
          sectionCss,
          stylesheetHref: "site.css",
          ...extra,
        }),
      );
      expect(document.title).not.toBe("");
      expect(document.documentElement.lang).toBe(spec.meta.language);
      expect(document.querySelectorAll("h1")).toHaveLength(
        document.querySelector("main h1") ? 1 : 0,
      );
      await expectNoA11yViolations(document.documentElement, {
        page: true,
        iframes: false,
      });
    });
  },
);
