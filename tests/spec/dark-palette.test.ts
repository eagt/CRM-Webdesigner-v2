import { describe, expect, it } from "vitest";
import {
  adjustColors,
  brandPalette,
  brandToTokens,
  checkContrast,
  DEFAULT_TOKENS,
  generateDarkPalette,
  PALETTE_CONTRAST,
  questionnaireAnswersSchema,
  tokensSchema,
} from "@/spec";
import { contrastRatio, toHex } from "@/spec/color";
import bakery from "../fixtures/questionnaire/bakery.json";

// P3.13: the dark palette, the theme choice and its tokens.

const primaries: string[] = [];
for (let r = 0; r < 256; r += 51) {
  for (let g = 0; g < 256; g += 51) {
    for (let b = 0; b < 256; b += 51) primaries.push(toHex([r, g, b]));
  }
}
primaries.push("#1d4ed8", "#ffeb3b", "#b45309", "#777777");

describe("generateDarkPalette", () => {
  it("makes a dark background and light text, secondary and states that read on it", () => {
    for (const primary of primaries) {
      const p = generateDarkPalette(primary);
      const bg = p.background;
      expect(contrastRatio("#000000", bg), primary).toBeLessThan(2.5);
      expect(contrastRatio(p.text, bg), primary).toBeGreaterThanOrEqual(
        PALETTE_CONTRAST.text,
      );
      expect(contrastRatio(p.secondary, bg), primary).toBeGreaterThanOrEqual(
        PALETTE_CONTRAST.secondary,
      );
      for (const state of Object.values(p.states)) {
        expect(contrastRatio(state, bg), primary).toBeGreaterThanOrEqual(
          PALETTE_CONTRAST.state,
        );
      }
    }
  });

  it("returns the primary as chosen, lower-cased, and is deterministic", () => {
    expect(generateDarkPalette("#B45309").primary).toBe("#b45309");
    expect(generateDarkPalette("#b45309")).toEqual(
      generateDarkPalette("#B45309"),
    );
  });

  it("gives a palette that passes every check once the primary is adjusted", () => {
    for (const primary of primaries) {
      const { colors } = adjustColors(generateDarkPalette(primary));
      expect(checkContrast(colors).passes, primary).toBe(true);
    }
  });

  it("throws a RangeError for anything but a six-digit hex colour", () => {
    expect(() => generateDarkPalette("blue")).toThrow(RangeError);
  });
});

describe("brandPalette with a theme", () => {
  it("is the light palette for light, and has no dark palette", () => {
    const result = brandPalette({ brandColor: "#b45309" }, undefined, "light");
    expect(result.colors).toEqual(
      brandPalette({ brandColor: "#b45309" }).colors,
    );
    expect(result.darkColors).toBeUndefined();
  });

  it("makes the main palette dark for dark, from the primary", () => {
    const { colors, darkColors } = brandPalette(
      { brandColor: "#4f9cf9" },
      undefined,
      "dark",
    );
    expect(darkColors).toBeUndefined();
    expect(contrastRatio("#000000", colors.background)).toBeLessThan(2.5);
    expect(checkContrast(colors).passes).toBe(true);
  });

  it("makes a dark palette from the default colour when none was chosen", () => {
    const { colors } = brandPalette({}, undefined, "dark");
    expect(contrastRatio("#000000", colors.background)).toBeLessThan(2.5);
    expect(checkContrast(colors).passes).toBe(true);
  });

  it("uses the chosen colours on the dark palette when the theme is dark", () => {
    const { colors } = brandPalette(
      {
        brandColor: "#4f9cf9",
        backgroundColor: "#101820",
        textColor: "#f5f5f5",
      },
      undefined,
      "dark",
    );
    expect(colors.background).toBe("#101820");
    expect(colors.text).toBe("#f5f5f5");
    expect(checkContrast(colors).passes).toBe(true);
  });

  it("keeps the chosen colours on the light palette and adds a dark one for both", () => {
    const { colors, darkColors } = brandPalette(
      { brandColor: "#b45309", backgroundColor: "#fffbe6" },
      undefined,
      "both",
    );
    expect(colors.background).toBe("#fffbe6");
    expect(darkColors).toBeDefined();
    expect(contrastRatio("#000000", darkColors!.background)).toBeLessThan(2.5);
    expect(checkContrast(colors).passes).toBe(true);
    expect(checkContrast(darkColors!).passes).toBe(true);
    expect(darkColors!.primary.length).toBe(7);
  });
});

describe("brandToTokens with a theme", () => {
  const brandOf = (extra: Record<string, unknown>) =>
    questionnaireAnswersSchema.parse({
      ...bakery,
      brand: { ...bakery.brand, ...extra },
    }).brand;

  it("has no darkColors for light, or when no theme was chosen", () => {
    expect(brandToTokens(brandOf({})).tokens.darkColors).toBeUndefined();
    expect(
      brandToTokens(brandOf({ theme: "light" })).tokens.darkColors,
    ).toBeUndefined();
  });

  it("has a dark main palette and no darkColors for dark", () => {
    const { tokens } = brandToTokens(brandOf({ theme: "dark" }));
    expect(tokens.darkColors).toBeUndefined();
    expect(contrastRatio("#000000", tokens.colors.background)).toBeLessThan(
      2.5,
    );
    expect(tokensSchema.safeParse(tokens).success).toBe(true);
  });

  it("has a light palette and a dark one for both, and the tokens stay valid", () => {
    const { tokens } = brandToTokens(brandOf({ theme: "both" }));
    expect(tokens.colors.primary).toBe("#b45309");
    expect(tokens.darkColors).toBeDefined();
    expect(tokensSchema.safeParse(tokens).success).toBe(true);
    expect({ ...tokens, darkColors: undefined, colors: null }).toEqual({
      ...brandToTokens(brandOf({})).tokens,
      darkColors: undefined,
      colors: null,
    });
  });

  it("leaves the default tokens alone", () => {
    expect(DEFAULT_TOKENS).not.toHaveProperty("darkColors");
  });
});

describe("the theme answer", () => {
  const check = (brand: Record<string, unknown>) =>
    questionnaireAnswersSchema.safeParse({
      ...bakery,
      brand: { ...bakery.brand, ...brand },
    });

  it("takes light, dark or both, or nothing", () => {
    for (const theme of ["light", "dark", "both"]) {
      expect(check({ theme }).success, theme).toBe(true);
    }
    for (const theme of ["", "Dark", "auto", "dark "]) {
      expect(check({ theme }).success, theme).toBe(false);
    }
    expect(check({}).success).toBe(true);
  });
});
