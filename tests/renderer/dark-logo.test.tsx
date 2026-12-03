import { afterEach, describe, expect, it } from "vitest";
import { planPage, SITE_CSS } from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { brandPalette, createDefaultTokens, type SiteSpec } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { editedSpec } from "./helpers";

// P3.21: an optional second logo for the dark theme. The header carries both
// pictures and the stylesheet shows one per theme (the switch's `data-theme`,
// or the device's preference with no saved choice), so no script is needed and
// the export carries it. Without a dark logo, or without a dark theme, nothing
// changes.

const sectionCss = readSectionCss();
const LOGO = "https://files.example/media/org/x/logo.png";
const DARK_LOGO = "https://files.example/media/org/x/logo-white.png";
const { colors, darkColors } = brandPalette(
  { brandColor: "#b45309" },
  undefined,
  "both",
);

type Raw = {
  meta: Record<string, unknown>;
  mediaLibrary: unknown[];
  design: { tokens: Record<string, unknown> };
};

/** The studio site with a logo, a dark logo and/or a dark theme. */
const site = (options: {
  logo?: boolean;
  darkLogo?: boolean;
  darkTheme?: boolean;
  logoStyle?: Record<string, string>;
}): SiteSpec =>
  editedSpec("valid-studio", (json) => {
    const raw = json as unknown as Raw;
    if (options.logo) {
      raw.mediaLibrary.push({
        id: "logo",
        kind: "image",
        url: LOGO,
        alt: "Logo",
        width: 640,
        height: 200,
      });
      raw.meta.logo = "logo";
      raw.meta.favicon = "logo";
    }
    if (options.darkLogo) {
      raw.mediaLibrary.push({
        id: "logo-dark",
        kind: "image",
        url: DARK_LOGO,
        alt: "Logo white",
        width: 600,
        height: 180,
      });
      raw.meta.darkLogo = "logo-dark";
    }
    if (options.logoStyle) raw.meta.logoStyle = options.logoStyle;
    if (options.darkTheme) {
      raw.design.tokens = {
        ...createDefaultTokens(),
        colors,
        darkColors: darkColors!,
      };
    }
  });

const parse = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");
const html = (spec: SiteSpec) => renderPageHtml(spec, "", { sectionCss });
const logos = (spec: SiteSpec) =>
  [...parse(html(spec)).querySelectorAll(".site-header__name img")].map(
    (img) => ({
      src: img.getAttribute("src"),
      className: img.className,
      alt: img.getAttribute("alt"),
      style: img.getAttribute("style"),
      width: img.getAttribute("width"),
      height: img.getAttribute("height"),
    }),
  );

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe("the dark logo in the page head data", () => {
  it("is null without a dark logo", () => {
    expect(
      planPage(site({ logo: true, darkTheme: true }), "").head.darkLogo,
    ).toBeNull();
  });

  it("is null without a dark theme, even when meta.darkLogo is set", () => {
    expect(
      planPage(site({ logo: true, darkLogo: true }), "").head.darkLogo,
    ).toBeNull();
  });

  it("is the library image with its size on a site with a dark theme", () => {
    expect(
      planPage(site({ logo: true, darkLogo: true, darkTheme: true }), "").head
        .darkLogo,
    ).toEqual({ url: DARK_LOGO, width: 600, height: 180 });
  });
});

describe("the header with a dark logo", () => {
  it("writes both pictures in the link home, the main one first, each with no alt text of its own", () => {
    const spec = site({ logo: true, darkLogo: true, darkTheme: true });
    const doc = parse(html(spec));
    const link = doc.querySelector(".site-header__name")!;
    expect(logos(spec)).toEqual([
      {
        src: LOGO,
        className: "site-header__logo site-header__logo--light",
        alt: "",
        style: null,
        width: "640",
        height: "200",
      },
      {
        src: DARK_LOGO,
        className: "site-header__logo site-header__logo--dark",
        alt: "",
        style: null,
        width: "600",
        height: "180",
      },
    ]);
    expect(link.textContent?.trim()).toBe(spec.meta.name);
  });

  it("gives both pictures the chosen size, and the background colour to the main one only", () => {
    const spec = site({
      logo: true,
      darkLogo: true,
      darkTheme: true,
      logoStyle: { size: "lg", backgroundColor: "#FFFFFF" },
    });
    const [main, dark] = logos(spec);
    expect(main!.className).toBe(
      "site-header__logo site-header__logo--light site-header__logo--filled site-header__logo--lg",
    );
    expect(main!.style).toContain("--logo-background:#ffffff");
    expect(dark!.className).toBe(
      "site-header__logo site-header__logo--dark site-header__logo--lg",
    );
    expect(dark!.style).toBeNull();
  });

  it("shows only the dark logo in the dark theme when there is no main logo", () => {
    expect(logos(site({ darkLogo: true, darkTheme: true }))).toEqual([
      expect.objectContaining({
        src: DARK_LOGO,
        className: "site-header__logo site-header__logo--dark",
      }),
    ]);
  });

  it("keeps the main logo's tab icon", () => {
    const doc = parse(
      html(site({ logo: true, darkLogo: true, darkTheme: true })),
    );
    expect(doc.querySelector('link[rel="icon"]')?.getAttribute("href")).toBe(
      LOGO,
    );
  });

  it("has no accessibility violations", async () => {
    const doc = parse(
      html(site({ logo: true, darkLogo: true, darkTheme: true })),
    );
    document.documentElement.lang = doc.documentElement.lang;
    document.head.innerHTML = doc.head.innerHTML;
    document.body.innerHTML = doc.body.innerHTML;
    await expectNoA11yViolations(document.body, { page: true });
  });
});

describe("a site without a dark logo is drawn as before", () => {
  it("writes one picture with the plain class when there is no dark logo", () => {
    expect(logos(site({ logo: true, darkTheme: true }))).toEqual([
      expect.objectContaining({ src: LOGO, className: "site-header__logo" }),
    ]);
  });

  it("ignores meta.darkLogo on a site with no dark theme: the page is the same as without it", () => {
    // The library item is in the spec, but nothing draws it.
    expect(html(site({ logo: true, darkLogo: true }))).toBe(
      html(site({ logo: true })),
    );
    expect(html(site({ logo: true, darkLogo: true }))).not.toContain(DARK_LOGO);
  });
});

describe("the stylesheet shows one logo per theme", () => {
  const compact = SITE_CSS.replace(/\s+/g, " ");

  it("hides the dark logo by default", () => {
    expect(compact).toMatch(/\.site-header__logo--dark \{ display: none; \}/);
  });

  it("swaps the logos when the switch chose dark", () => {
    expect(compact).toContain(
      ':root[data-theme="dark"] .site-header__logo--light { display: none; }',
    );
    expect(compact).toContain(
      ':root[data-theme="dark"] .site-header__logo--dark { display: block; }',
    );
  });

  it("swaps them for a device that prefers dark, unless light was chosen", () => {
    const media = compact.slice(
      compact.indexOf("@media (prefers-color-scheme: dark)"),
    );
    expect(media).toContain(
      ':root:not([data-theme="light"]) .site-header__logo--light { display: none; }',
    );
    expect(media).toContain(
      ':root:not([data-theme="light"]) .site-header__logo--dark { display: block; }',
    );
  });

  it("puts the hiding rule after the logo's own display rule, so it wins", () => {
    expect(compact.indexOf(".site-header__logo--dark {")).toBeGreaterThan(
      compact.indexOf(".site-header__logo {"),
    );
  });
});
