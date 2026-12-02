import { afterEach, describe, expect, it } from "vitest";
import { SITE_CSS, planPage, tokensToCssVariables } from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { allFixturePages, editedSpec, fixtureSpec } from "./helpers";

// P3.16: a section's own look, written by the renderer as variables on a
// wrapper around that section only. A section with no style is drawn exactly
// as before: no wrapper, no attribute.

const sectionCss = readSectionCss();
const parse = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");

const FULL = {
  backgroundColor: "#0b1f2a",
  textColor: "#f5f9fb",
  buttonColor: "#ffb703",
  headingFont: { family: "Lora", source: "google" },
  bodyFont: { family: "Inter", source: "google" },
  headingSize: "3xl",
  bodySize: "lg",
};

/** The studio fixture with a style on its first section, and optionally on a footer. */
function styled(style: unknown, footerStyle?: unknown) {
  return editedSpec("valid-studio", (raw) => {
    const spec = raw as unknown as {
      pages: { sections: { type: string; style?: unknown }[] }[];
    };
    spec.pages[0].sections[0].style = style;
    if (footerStyle) {
      const footer = spec.pages[0].sections.find((s) => s.type === "footer");
      if (footer) footer.style = footerStyle;
    }
  });
}

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe("a section with no style", () => {
  it("is drawn with no wrapper and no attribute, on every page of every fixture", () => {
    for (const { fixture, slug } of allFixturePages()) {
      const html = renderPageHtml(fixtureSpec(fixture), slug, { sectionCss });
      expect(html, `${fixture} ${slug}`).not.toContain("data-section-style");
      // (The stylesheet names the class; no element carries it.)
      expect(
        parse(html).querySelector(".section-style, [data-section-style]"),
        `${fixture} ${slug}`,
      ).toBeNull();
    }
  });
});

describe("a section with a style", () => {
  const doc = () => parse(renderPageHtml(styled(FULL), "", { sectionCss }));
  const plain = () =>
    parse(renderPageHtml(fixtureSpec("valid-studio"), "", { sectionCss }));

  it("is wrapped once, in place, and the page has as many top-level sections as before", () => {
    const page = doc();
    const wrapped = page.querySelectorAll("main > [data-section-style]");
    expect(wrapped).toHaveLength(1);
    expect(wrapped[0]?.firstElementChild?.tagName).toBe("SECTION");
    expect(page.querySelectorAll("main > *")).toHaveLength(
      plain().querySelectorAll("main > *").length,
    );
    // The wrapper is the first section's place.
    expect(page.querySelector("main > *:first-child")).toBe(wrapped[0]);
  });

  it("sets exactly the chosen parts as variables, with the site's own font stacks", () => {
    const spec = styled(FULL);
    const style = doc()
      .querySelector("[data-section-style]")!
      .getAttribute("style")!;
    const vars = Object.fromEntries(
      style
        .split(";")
        .filter(Boolean)
        .map((part) => {
          const [name, ...value] = part.split(":");
          return [name.trim(), value.join(":").trim()];
        }),
    );
    const site = tokensToCssVariables({
      ...spec.design.tokens,
      fonts: {
        heading: { family: "Lora", source: "google" },
        body: { family: "Inter", source: "google" },
      },
    });
    expect(vars).toEqual({
      "--color-background": "#0b1f2a",
      "--color-text": "#f5f9fb",
      "--color-primary": "#ffb703",
      "--font-heading": site["--font-heading"],
      "--font-body": site["--font-body"],
    });
  });

  it("carries the sizes as classes, and no inline size", () => {
    const wrapper = doc().querySelector("[data-section-style]")!;
    expect(wrapper.className).toBe(
      "section-style section-style--heading-3xl section-style--body-lg",
    );
    expect(wrapper.getAttribute("style")).not.toMatch(/font-size|px|rem/);
  });

  it("writes only the parts that were chosen", () => {
    const wrapper = parse(
      renderPageHtml(styled({ textColor: "#112233" }), "", { sectionCss }),
    ).querySelector("[data-section-style]")!;
    expect(wrapper.getAttribute("style")).toBe("--color-text:#112233");
    expect(wrapper.className).toBe("section-style");
  });

  it("lower-cases a colour and never writes anything the schema would refuse", () => {
    const wrapper = parse(
      renderPageHtml(styled({ backgroundColor: "#AABBCC" }), "", {
        sectionCss,
      }),
    ).querySelector("[data-section-style]")!;
    expect(wrapper.getAttribute("style")).toBe("--color-background:#aabbcc");
    expect(() => styled({ backgroundColor: "red; } body { x" })).toThrow();
  });

  it("leaves the other sections and the header alone", () => {
    const base = plain();
    const after = doc();
    const rest = (d: Document) =>
      [...d.querySelectorAll("main > *")]
        .slice(1)
        .map((el) => el.outerHTML)
        .join("");
    expect(rest(after)).toBe(rest(base));
    expect(after.querySelector("header")?.outerHTML).toBe(
      base.querySelector("header")?.outerHTML,
    );
  });

  it("is the same bytes every time", () => {
    const spec = styled(FULL);
    expect(renderPageHtml(spec, "", { sectionCss })).toBe(
      renderPageHtml(spec, "", { sectionCss }),
    );
  });
});

describe("a styled footer", () => {
  it("is still the page's footer landmark, after the main content", () => {
    const html = renderPageHtml(
      styled(undefined as never, { backgroundColor: "#101820" }),
      "",
      { sectionCss },
    );
    const d = parse(html);
    expect(d.querySelectorAll("footer")).toHaveLength(1);
    expect(
      d.querySelector("body > [data-section-style] > footer"),
    ).toBeTruthy();
  });
});

describe("the fonts a section chooses", () => {
  it("are loaded with the site's fonts, and an unlisted one is refused before it gets here", () => {
    const spec = styled({ headingFont: { family: "Lora", source: "google" } });
    const { head } = planPage(spec, "");
    expect(head.fontsHref).toContain("Lora");
    expect(head.uncuratedFonts).toEqual([]);
    // Still the site's own fonts too.
    expect(head.fontsHref).toContain(
      encodeURIComponent(spec.design.tokens.fonts.heading.family).replace(
        /%20/g,
        "+",
      ),
    );
  });

  it("add nothing when no section chooses one", () => {
    const base = planPage(fixtureSpec("valid-studio"), "").head.fontsHref;
    const spec = styled({ textColor: "#112233" });
    expect(planPage(spec, "").head.fontsHref).toBe(base);
  });
});

describe("the page's own stylesheet for a section's look", () => {
  it("paints the background and text colour, and has one rule for each size", () => {
    expect(SITE_CSS).toMatch(
      /\.section-style\s*\{[^}]*background:\s*var\(--color-background\)/,
    );
    expect(SITE_CSS).toMatch(
      /\.section-style\s*\{[^}]*color:\s*var\(--color-text\)/,
    );
    for (const size of ["lg", "xl", "2xl", "3xl", "4xl"]) {
      expect(SITE_CSS).toContain(`.section-style--heading-${size}`);
      expect(SITE_CSS).toContain(`font-size: var(--text-${size})`);
    }
    for (const size of ["sm", "base", "lg", "xl"]) {
      expect(SITE_CSS).toContain(`.section-style--body-${size}`);
    }
  });
});

describe("accessibility", () => {
  it("has no violations on a page with a styled section and a styled footer", async () => {
    const html = renderPageHtml(
      styled(
        {
          backgroundColor: "#ffffff",
          textColor: "#202124",
          headingSize: "4xl",
        },
        { backgroundColor: "#ffffff" },
      ),
      "",
      { sectionCss },
    );
    const d = parse(html);
    document.documentElement.lang = d.documentElement.lang;
    document.head.innerHTML = d.head.innerHTML;
    document.body.innerHTML = d.body.innerHTML;
    await expectNoA11yViolations(document.body, { page: true });
  });
});
