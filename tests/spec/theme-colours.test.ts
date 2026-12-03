import { describe, expect, it } from "vitest";
import {
  adjustShade,
  contrastRatio,
  CONTRAST_REQUIREMENTS,
  createDefaultTokens,
  generateDarkPalette,
  adjustColors,
  runThemeColour,
  sectionThemeColours,
} from "@/spec";

// P3.20a: a section's own colours and a word's own colour, in both themes.
// A section with its own background looks the same in both; one on the site
// background keeps its colours in the light theme and moves them to the
// nearest shade that reads on the dark background in the dark theme.

const light = createDefaultTokens().colors;
const dark = adjustColors(generateDarkPalette(light.primary)).colors;
const AA = CONTRAST_REQUIREMENTS.text;

describe("sectionThemeColours", () => {
  it("is empty for no style, and for a style with no colour", () => {
    expect(sectionThemeColours(undefined, light, dark)).toEqual({});
    expect(sectionThemeColours({ headingSize: "3xl" }, light, dark)).toEqual(
      {},
    );
  });

  it("keeps a section with its own background the same in both themes, its text and buttons pinned to the light ones", () => {
    const own = sectionThemeColours(
      { backgroundColor: "#FFF4D6" },
      light,
      dark,
    );
    expect(own).toEqual({
      background: { light: "#fff4d6", dark: "#fff4d6" },
      text: { light: light.text, dark: light.text },
      button: { light: light.primary, dark: light.primary },
    });
    const chosen = sectionThemeColours(
      {
        backgroundColor: "#0b1f2a",
        textColor: "#f5f9fb",
        buttonColor: "#ffb703",
      },
      light,
      dark,
    );
    expect(chosen).toEqual({
      background: { light: "#0b1f2a", dark: "#0b1f2a" },
      text: { light: "#f5f9fb", dark: "#f5f9fb" },
      button: { light: "#ffb703", dark: "#ffb703" },
    });
  });

  it("moves the text and button colours of a section on the site background to a shade that reads on the dark background", () => {
    const result = sectionThemeColours(
      { textColor: "#1A2B3C", buttonColor: "#0040a0" },
      light,
      dark,
    );
    expect(result.background).toBeUndefined();
    expect(result.text?.light).toBe("#1a2b3c");
    expect(result.button?.light).toBe("#0040a0");
    expect(result.text?.dark).toBe(
      adjustShade("#1a2b3c", dark.background, AA).hex,
    );
    expect(result.button?.dark).toBe(
      adjustShade("#0040a0", dark.background, AA).hex,
    );
    for (const pair of [result.text!, result.button!]) {
      expect(contrastRatio(pair.dark, dark.background)).toBeGreaterThanOrEqual(
        AA,
      );
    }
  });

  it("leaves a colour that already reads on the dark background as it is", () => {
    const result = sectionThemeColours({ textColor: "#fafafa" }, light, dark);
    expect(result.text).toEqual({ light: "#fafafa", dark: "#fafafa" });
  });
});

describe("runThemeColour", () => {
  it("is nothing for a run with neither a colour nor a highlight", () => {
    expect(
      runThemeColour({ start: 0, end: 2, bold: true }, undefined, light, dark),
    ).toBeUndefined();
  });

  it("keeps a highlighted run the same in both themes: its colour, or the section's text, or the site's light text", () => {
    const run = { start: 0, end: 2, highlight: "#fde047" };
    expect(runThemeColour(run, undefined, light, dark)).toEqual({
      light: light.text,
      dark: light.text,
    });
    expect(runThemeColour(run, { textColor: "#222222" }, light, dark)).toEqual({
      light: "#222222",
      dark: "#222222",
    });
    expect(
      runThemeColour({ ...run, color: "#7A0000" }, undefined, light, dark),
    ).toEqual({ light: "#7a0000", dark: "#7a0000" });
  });

  it("moves a coloured run to a shade that reads on its section's dark background", () => {
    const run = { start: 0, end: 2, color: "#10306a" };
    const onSite = runThemeColour(run, undefined, light, dark)!;
    expect(onSite.light).toBe("#10306a");
    expect(onSite.dark).toBe(adjustShade("#10306a", dark.background, AA).hex);
    expect(contrastRatio(onSite.dark, dark.background)).toBeGreaterThanOrEqual(
      AA,
    );

    // On a section with its own background the run is judged on that background.
    const onOwn = runThemeColour(
      run,
      { backgroundColor: "#ffffff" },
      light,
      dark,
    )!;
    expect(onOwn).toEqual({ light: "#10306a", dark: "#10306a" });
  });
});
