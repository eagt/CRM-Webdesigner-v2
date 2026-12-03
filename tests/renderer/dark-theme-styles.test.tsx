import { afterEach, describe, expect, it } from "vitest";
import {
  adjustColors,
  adjustShade,
  CONTRAST_REQUIREMENTS,
  generateDarkPalette,
} from "@/spec";
import { SITE_CSS } from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { editedSpec, fixtureSpec } from "./helpers";

// P3.20a: on a site with a dark theme, a section's own colours and a word's own
// colour follow the switch. The light value is written as the fallback of a
// variable the stylesheet fills only in the dark theme, so the light theme and
// a site without a dark theme draw exactly as before.

const sectionCss = readSectionCss();
const parse = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");
const AA = CONTRAST_REQUIREMENTS.text;

const base = fixtureSpec("valid-studio");
const light = base.design.tokens.colors;
const dark = adjustColors(generateDarkPalette(light.primary)).colors;

/** valid-studio with a dark theme, a style and runs on its first section. */
function site(options: {
  darkTheme?: boolean;
  style?: unknown;
  textStyles?: unknown;
}) {
  return editedSpec("valid-studio", (raw) => {
    const spec = raw as unknown as {
      design: { tokens: { darkColors?: unknown } };
      pages: { sections: { style?: unknown; textStyles?: unknown }[] }[];
    };
    if (options.darkTheme !== false) spec.design.tokens.darkColors = dark;
    const first = spec.pages[0].sections[0];
    if (options.style) first.style = options.style;
    if (options.textStyles) first.textStyles = options.textStyles;
  });
}

const styleOf = (element: Element | null) =>
  Object.fromEntries(
    (element?.getAttribute("style") ?? "")
      .split(";")
      .filter(Boolean)
      .map((part) => {
        const at = part.indexOf(":");
        return [part.slice(0, at).trim(), part.slice(at + 1).trim()];
      }),
  );
const wrapper = (html: string) =>
  parse(html).querySelector("[data-section-style]");
const span = (html: string) => parse(html).querySelector("[data-text-run]");

describe("a styled section on a site with a dark theme", () => {
  it("on the site background: its text and button colours switch to a readable shade in the dark theme", () => {
    const html = renderPageHtml(
      site({ style: { textColor: "#1a2b3c", buttonColor: "#0040a0" } }),
      "",
      { sectionCss },
    );
    expect(styleOf(wrapper(html))).toEqual({
      "--color-text": "var(--if-dark-text,#1a2b3c)",
      "--dark-text": adjustShade("#1a2b3c", dark.background, AA).hex,
      "--color-primary": "var(--if-dark-button,#0040a0)",
      "--dark-button": adjustShade("#0040a0", dark.background, AA).hex,
    });
  });

  it("with its own background: looks the same in both themes, text and buttons pinned", () => {
    const html = renderPageHtml(
      site({ style: { backgroundColor: "#fff4d6" } }),
      "",
      {
        sectionCss,
      },
    );
    expect(styleOf(wrapper(html))).toEqual({
      "--color-background": "#fff4d6",
      "--color-text": light.text,
      "--color-primary": light.primary,
    });
  });

  it("a colour that already reads on the dark background is written once", () => {
    const html = renderPageHtml(site({ style: { textColor: "#fafafa" } }), "", {
      sectionCss,
    });
    expect(styleOf(wrapper(html))).toEqual({ "--color-text": "#fafafa" });
  });
});

describe("a styled section on a site without a dark theme", () => {
  it("is written as before", () => {
    const html = renderPageHtml(
      site({ darkTheme: false, style: { textColor: "#1a2b3c" } }),
      "",
      { sectionCss },
    );
    expect(wrapper(html)?.getAttribute("style")).toBe("--color-text:#1a2b3c");
  });
});

describe("styled words on a site with a dark theme", () => {
  it("a coloured word switches to a readable shade in the dark theme", () => {
    const html = renderPageHtml(
      site({
        textStyles: { heading: [{ start: 0, end: 4, color: "#10306a" }] },
      }),
      "",
      { sectionCss },
    );
    expect(styleOf(span(html))).toEqual({
      color: "var(--if-dark-color,#10306a)",
      "--dark-color": adjustShade("#10306a", dark.background, AA).hex,
    });
  });

  it("a highlighted word keeps one colour in both themes", () => {
    const html = renderPageHtml(
      site({
        textStyles: { heading: [{ start: 0, end: 4, highlight: "#fde047" }] },
      }),
      "",
      { sectionCss },
    );
    expect(styleOf(span(html))).toEqual({
      color: light.text,
      "background-color": "#fde047",
    });
  });

  it("on a site without a dark theme, a word is written as before", () => {
    const html = renderPageHtml(
      site({
        darkTheme: false,
        textStyles: { heading: [{ start: 0, end: 4, color: "#10306a" }] },
      }),
      "",
      { sectionCss },
    );
    expect(span(html)?.getAttribute("style")).toBe("color:#10306a");
  });
});

describe("the stylesheet", () => {
  it("fills the dark values only in the dark theme: chosen, or the device's choice with none saved", () => {
    const css = SITE_CSS.replace(/\s+/g, " ");
    for (const scope of [
      ':root[data-theme="dark"]',
      ':root:not([data-theme="light"])',
    ]) {
      expect(css).toContain(
        `${scope} .section-style { --if-dark-text: var(--dark-text); --if-dark-button: var(--dark-button); }`,
      );
      expect(css).toContain(
        `${scope} .text-run { --if-dark-color: var(--dark-color); }`,
      );
    }
    expect(css).toContain("@media (prefers-color-scheme: dark)");
  });
});

describe("accessibility", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("lang");
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  it("a page with styled sections and words on a dark-theme site has no violations", async () => {
    // The stylesheet is linked, not inline: jsdom would try to parse every rule.
    const doc = parse(
      renderPageHtml(
        site({
          style: { textColor: "#1a2b3c" },
          textStyles: { heading: [{ start: 0, end: 4, color: "#10306a" }] },
        }),
        "",
        { sectionCss, stylesheetHref: "site.css" },
      ),
    );
    document.documentElement.lang = doc.documentElement.lang;
    document.head.innerHTML = doc.head.innerHTML;
    document.body.innerHTML = doc.body.innerHTML;
    await expectNoA11yViolations(document.documentElement, {
      page: true,
      iframes: false,
    });
  });
});
