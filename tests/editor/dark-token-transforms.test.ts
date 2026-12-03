import { describe, expect, it } from "vitest";
import {
  addDarkTheme,
  applyContrastFixes,
  removeDarkTheme,
  setColor,
} from "@/editor/token-transforms";
import { colourWarnings } from "@/editor/token-warnings";
import {
  adjustColors,
  checkContrast,
  generateDarkPalette,
  type SiteSpec,
} from "@/spec";
import { editedSpec, fixtureSpec } from "../renderer/helpers";

// P3.20a: the dark palette is edited in the editor like the main one: one
// colour at a time, the contrast fixes, made from the primary, added and taken
// away. The main palette is never touched by a dark edit, and the reverse.

const lightOnly = fixtureSpec("valid-studio");
const primary = lightOnly.design.tokens.colors.primary;
const madeDark = adjustColors(generateDarkPalette(primary)).colors;

function withDark(dark = madeDark): SiteSpec {
  return editedSpec("valid-studio", (raw) => {
    (
      raw as { design: { tokens: { darkColors?: unknown } } }
    ).design.tokens.darkColors = dark;
  });
}

describe("setColor in the dark theme", () => {
  it("changes only the dark palette, stored in lower case, and makes the template custom", () => {
    const spec = withDark();
    const result = setColor(spec, "text", "#EEEEEE", "dark");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.design.tokens.darkColors?.text).toBe("#eeeeee");
    expect(result.spec.design.tokens.colors).toEqual(spec.design.tokens.colors);
    expect(result.spec.design.template).toBe("custom");
    // A state colour of the dark palette.
    const state = setColor(spec, "error", "#ff8080", "dark");
    expect(state.ok && state.spec.design.tokens.darkColors?.states.error).toBe(
      "#ff8080",
    );
  });

  it("refuses a site with no dark theme, and a light edit leaves the dark palette alone", () => {
    expect(setColor(lightOnly, "text", "#eeeeee", "dark")).toEqual({
      ok: false,
      reason: "invalid",
    });
    const spec = withDark();
    const light = setColor(spec, "text", "#111111");
    expect(light.ok && light.spec.design.tokens.darkColors).toEqual(
      spec.design.tokens.darkColors,
    );
  });
});

describe("the dark palette's contrast", () => {
  it("is checked on its own background, and the fixes move only dark colours", () => {
    const failing = { ...madeDark, text: "#333333" };
    const spec = withDark(failing);
    expect(
      colourWarnings(spec.design.tokens, "dark").some((w) =>
        w.path.endsWith(".text"),
      ),
    ).toBe(true);
    expect(colourWarnings(spec.design.tokens)).toEqual(
      colourWarnings(lightOnly.design.tokens),
    );

    const fixed = applyContrastFixes(spec, "dark");
    expect(fixed.ok).toBe(true);
    if (!fixed.ok) return;
    expect(checkContrast(fixed.spec.design.tokens.darkColors!).passes).toBe(
      true,
    );
    expect(fixed.spec.design.tokens.colors).toEqual(spec.design.tokens.colors);
  });
});

describe("adding and removing the dark theme", () => {
  it("adds a dark palette made from the main primary, which passes every check", () => {
    const result = addDarkTheme(lightOnly);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.design.tokens.darkColors).toEqual(madeDark);
    expect(checkContrast(result.spec.design.tokens.darkColors!).passes).toBe(
      true,
    );
    expect(result.spec.design.tokens.colors).toEqual(
      lightOnly.design.tokens.colors,
    );
  });

  it("remakes a dark palette that was changed by hand", () => {
    const spec = withDark({ ...madeDark, text: "#dddddd" });
    const result = addDarkTheme(spec);
    expect(result.ok && result.spec.design.tokens.darkColors).toEqual(madeDark);
    expect(addDarkTheme(withDark())).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });

  it("removes the dark palette and nothing else", () => {
    const result = removeDarkTheme(withDark());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.design.tokens.darkColors).toBeUndefined();
    expect(result.spec.design.tokens.colors).toEqual(
      lightOnly.design.tokens.colors,
    );
    expect(removeDarkTheme(lightOnly)).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });
});
