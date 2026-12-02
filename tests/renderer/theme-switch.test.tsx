import { afterEach, describe, expect, it } from "vitest";
import {
  THEME_SCRIPT,
  planPage,
  tokensToCss,
  tokensToCssVariables,
} from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import {
  brandPalette,
  checkContrast,
  createDefaultTokens,
  type DesignTokens,
} from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { editedSpec, fixtureSpec } from "./helpers";

// P3.13: the dark palette as a theme, the switch in the header, and the
// script that remembers the visitor's choice. All of it is static: it runs
// on any host with no server of ours.

const sectionCss = readSectionCss();
const bothTokens = (): DesignTokens => {
  const { colors, darkColors } = brandPalette(
    { brandColor: "#b45309" },
    undefined,
    "both",
  );
  return { ...createDefaultTokens(), colors, darkColors: darkColors! };
};
const withDark = () =>
  editedSpec("valid-studio", (spec) => {
    const tokens = bothTokens();
    (spec as { design: { tokens: unknown } }).design.tokens = tokens;
  });

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-theme");
  localStorage.clear();
});

describe("tokens to CSS with a dark palette", () => {
  it("writes nothing about themes when there is no dark palette", () => {
    const css = tokensToCss(createDefaultTokens());
    expect(css).not.toContain("data-theme");
    expect(css).not.toContain("prefers-color-scheme");
    expect(css).not.toContain("color-scheme");
  });

  it("writes the dark colours under data-theme=dark, and for a device that prefers dark", () => {
    const tokens = bothTokens();
    const css = tokensToCss(tokens);
    const dark = tokens.darkColors!;
    expect(css).toContain(':root[data-theme="dark"] {');
    expect(css).toContain(`--color-background: ${dark.background};`);
    expect(css).toContain("@media (prefers-color-scheme: dark)");
    expect(css).toContain(':root:not([data-theme="light"]) {');
    expect(css).toContain("color-scheme: dark;");
    expect(css).toContain(':root[data-theme="light"] {');
  });

  it("gives the dark block exactly the colour variables and nothing else", () => {
    const css = tokensToCss(bothTokens());
    const block = css.split(':root[data-theme="dark"] {')[1]!.split("}")[0]!;
    const names = [...block.matchAll(/(--[a-z-]+):/g)].map((m) => m[1]);
    expect(names).toEqual([
      "--color-primary",
      "--color-secondary",
      "--color-background",
      "--color-text",
      "--color-success",
      "--color-warning",
      "--color-error",
      "--color-info",
    ]);
  });

  it("leaves the variable list of the main theme as it was", () => {
    expect(Object.keys(tokensToCssVariables(bothTokens()))).toEqual(
      Object.keys(tokensToCssVariables(createDefaultTokens())),
    );
  });

  it("both palettes pass the contrast checks", () => {
    const tokens = bothTokens();
    expect(checkContrast(tokens.colors).passes).toBe(true);
    expect(checkContrast(tokens.darkColors!).passes).toBe(true);
  });
});

describe("the page with a switch", () => {
  it("has no switch and no script when the site has one palette", () => {
    const html = renderPageHtml(fixtureSpec("valid-studio"), "", {
      sectionCss,
    });
    expect(html).not.toContain("data-theme-toggle");
    expect(html).not.toContain("localStorage");
    expect(planPage(fixtureSpec("valid-studio"), "").head.themeSwitch).toBe(
      false,
    );
  });

  it("has the switch in the header and the script in the head when there is a dark palette", () => {
    const spec = withDark();
    expect(planPage(spec, "").head.themeSwitch).toBe(true);
    const doc = new DOMParser().parseFromString(
      renderPageHtml(spec, "", { sectionCss }),
      "text/html",
    );
    const button = doc.querySelector("header [data-theme-toggle]")!;
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.getAttribute("aria-label")).toBe("Dark Theme");
    expect(doc.querySelector("head script")?.textContent).toBe(THEME_SCRIPT);
  });

  it("puts the switch in a header even when the site has no navigation", () => {
    const spec = editedSpec("valid-studio", (raw) => {
      const s = raw as {
        navigation: { header: unknown[] };
        design: { tokens: unknown };
      };
      s.navigation.header = [];
      s.design.tokens = bothTokens();
    });
    const doc = new DOMParser().parseFromString(
      renderPageHtml(spec, "", { sectionCss }),
      "text/html",
    );
    expect(doc.querySelector("header [data-theme-toggle]")).toBeTruthy();
  });

  it("is deterministic and the script cannot end its own element", () => {
    const spec = withDark();
    expect(renderPageHtml(spec, "", { sectionCss })).toBe(
      renderPageHtml(spec, "", { sectionCss }),
    );
    expect(THEME_SCRIPT).not.toMatch(/<\/script/i);
  });

  it("has no accessibility violations", async () => {
    const doc = new DOMParser().parseFromString(
      renderPageHtml(withDark(), "", { sectionCss }),
      "text/html",
    );
    document.documentElement.lang = doc.documentElement.lang;
    document.head.innerHTML = doc.head.innerHTML;
    document.body.innerHTML = doc.body.innerHTML;
    await expectNoA11yViolations(document.body, { page: true });
  });
});

describe("THEME_SCRIPT in a browser", () => {
  const run = () => {
    new Function(THEME_SCRIPT)();
    document.dispatchEvent(new Event("DOMContentLoaded"));
  };
  const page = () => {
    document.body.innerHTML =
      '<header><button type="button" data-theme-toggle aria-pressed="false" aria-label="Dark Theme"></button></header>';
  };
  const click = () =>
    (document.querySelector("[data-theme-toggle]") as HTMLElement).click();

  it("applies a saved choice before anything is painted", () => {
    localStorage.setItem("theme", "dark");
    page();
    new Function(THEME_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("ignores a saved value that is not a theme", () => {
    localStorage.setItem("theme", "<script>");
    page();
    new Function(THEME_SCRIPT)();
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("switches to dark and back, remembers it, and keeps aria-pressed true while dark", () => {
    page();
    run();
    const button = document.querySelector("[data-theme-toggle]")!;
    click();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem("theme")).toBe("dark");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    click();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(localStorage.getItem("theme")).toBe("light");
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("starts pressed when the saved choice is dark", () => {
    localStorage.setItem("theme", "dark");
    page();
    run();
    expect(
      document
        .querySelector("[data-theme-toggle]")
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("still switches when the browser refuses to store the choice", () => {
    page();
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("blocked");
    };
    try {
      run();
      click();
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    } finally {
      Storage.prototype.setItem = original;
    }
  });
});
