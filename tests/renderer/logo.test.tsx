import { afterEach, describe, expect, it } from "vitest";
import { planPage } from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { editedSpec, fixtureSpec } from "./helpers";

// P3.14: the uploaded logo in the header, and the small copy as the tab icon.

const sectionCss = readSectionCss();
const LOGO = "https://files.example/media/org/x/logo.png";
const ICON = "https://files.example/media/org/x/icon.png";

const withLogo = (icon: boolean) =>
  editedSpec("valid-studio", (raw) => {
    const spec = raw as unknown as {
      meta: Record<string, unknown>;
      mediaLibrary: unknown[];
    };
    const name = "Logo";
    spec.mediaLibrary.push({
      id: "logo",
      kind: "image",
      url: LOGO,
      alt: name,
      width: 640,
      height: 200,
    });
    spec.meta.logo = "logo";
    spec.meta.favicon = "logo";
    if (icon) {
      spec.mediaLibrary.push({
        id: "icon",
        kind: "image",
        url: ICON,
        alt: name,
        width: 192,
        height: 192,
      });
      spec.meta.favicon = "icon";
    }
  });

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

const parse = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");

describe("the logo in the page head data", () => {
  it("is null when the site has no logo", () => {
    expect(planPage(fixtureSpec("valid-studio"), "").head.logo).toBeNull();
  });

  it("is the library image with its size when meta.logo is set", () => {
    expect(planPage(withLogo(false), "").head.logo).toEqual({
      url: LOGO,
      width: 640,
      height: 200,
    });
  });
});

describe("the logo in the header", () => {
  it("shows no picture when the site has no logo", () => {
    const doc = parse(
      renderPageHtml(fixtureSpec("valid-studio"), "", { sectionCss }),
    );
    expect(doc.querySelector(".site-header img")).toBeNull();
  });

  it("puts the picture before the site name, as part of the link home, with its size and no alt text of its own", () => {
    const doc = parse(renderPageHtml(withLogo(false), "", { sectionCss }));
    const link = doc.querySelector(".site-header__name")!;
    const img = link.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(LOGO);
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("width")).toBe("640");
    expect(img.getAttribute("height")).toBe("200");
    expect(img.className).toBe("site-header__logo");
    // The name is still there, so the link has its name.
    expect(link.textContent?.trim()).toBe(
      fixtureSpec("valid-studio").meta.name,
    );
    expect(link.firstElementChild).toBe(img);
  });

  it("uses the small copy as the browser-tab icon when there is one, else the logo", () => {
    expect(
      parse(renderPageHtml(withLogo(true), "", { sectionCss }))
        .querySelector('link[rel="icon"]')
        ?.getAttribute("href"),
    ).toBe(ICON);
    expect(
      parse(renderPageHtml(withLogo(false), "", { sectionCss }))
        .querySelector('link[rel="icon"]')
        ?.getAttribute("href"),
    ).toBe(LOGO);
  });

  it("has no accessibility violations", async () => {
    const doc = parse(renderPageHtml(withLogo(true), "", { sectionCss }));
    document.documentElement.lang = doc.documentElement.lang;
    document.head.innerHTML = doc.head.innerHTML;
    document.body.innerHTML = doc.body.innerHTML;
    await expectNoA11yViolations(document.body, { page: true });
  });
});

describe("the look of the logo (P3.19)", () => {
  const styled = (style: Record<string, string>) => {
    const spec = withLogo(false);
    (spec.meta as Record<string, unknown>).logoStyle = style;
    return spec;
  };
  const img = (spec: ReturnType<typeof withLogo>) =>
    parse(renderPageHtml(spec, "", { sectionCss })).querySelector(
      ".site-header__logo",
    )!;

  it("adds the style to the head data only when there is one", () => {
    expect(planPage(withLogo(false), "").head.logo).not.toHaveProperty("size");
    expect(
      planPage(styled({ size: "lg", backgroundColor: "#AABBCC" }), "").head
        .logo,
    ).toMatchObject({ size: "lg", backgroundColor: "#aabbcc" });
  });

  it("sets the background as a custom property and a modifier class", () => {
    const el = img(styled({ backgroundColor: "#AABBCC" }));
    expect(el.getAttribute("style")).toContain("--logo-background:#aabbcc");
    expect(el.classList.contains("site-header__logo--filled")).toBe(true);
  });

  it("picks the size by class, and md is the default (no class)", () => {
    expect(
      img(styled({ size: "lg" })).classList.contains("site-header__logo--lg"),
    ).toBe(true);
    expect(
      img(styled({ size: "sm" })).classList.contains("site-header__logo--sm"),
    ).toBe(true);
    expect(img(styled({ size: "md" })).className).toBe("site-header__logo");
  });

  it("leaves an unstyled logo exactly as before", () => {
    const el = img(withLogo(false));
    expect(el.className).toBe("site-header__logo");
    expect(el.getAttribute("style")).toBeNull();
  });
});

describe("the logo with the dark theme (P3.19)", () => {
  it("is the same picture in the header whatever the theme: one logo, both palettes", async () => {
    const { brandPalette, createDefaultTokens } = await import("@/spec");
    const spec = withLogo(false);
    const { colors, darkColors } = brandPalette(
      { brandColor: "#b45309" },
      undefined,
      "both",
    );
    (spec as { design: { tokens: unknown } }).design.tokens = {
      ...createDefaultTokens(),
      colors,
      darkColors: darkColors!,
    };
    const html = renderPageHtml(spec, "", { sectionCss });
    expect(html).toContain("--color-background");
    expect(html).toContain('data-theme-toggle=""');
    const img = parse(html).querySelector(".site-header__logo")!;
    expect(img.getAttribute("src")).toBe(LOGO);
  });
});
