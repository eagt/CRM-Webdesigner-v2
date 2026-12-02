import { describe, expect, it } from "vitest";
import { tokensToCss } from "@/renderer";
import {
  brandColors,
  brandFonts,
  brandPalette,
  brandToTokens,
  checkContrast,
  CURATED_FONTS,
  DEFAULT_TEMPLATE,
  DEFAULT_TOKENS,
  FONT_MOODS,
  fontPairingsByMood,
  generatePalette,
  googleFontsCssUrl,
  isCuratedFamily,
  questionnaireAnswersSchema,
  starterSpec,
  tokensSchema,
  uncuratedGoogleFonts,
} from "@/spec";
import { toHex } from "@/spec/color";
import bakery from "../fixtures/questionnaire/bakery.json";
import minimal from "../fixtures/questionnaire/minimal.json";
import { deepFreeze } from "./helpers";

// P3.4: brand style (colour, mood, named font) to design tokens.

const brandOf = (value: unknown) =>
  questionnaireAnswersSchema.parse(value).brand;

/** 729 colours on a 9-step grid per channel, including #000000 and #ffffff. */
const grid: string[] = [];
for (let r = 0; r < 256; r += 32) {
  for (let g = 0; g < 256; g += 32) {
    for (let b = 0; b < 256; b += 32) grid.push(toHex([r, g, b]));
  }
}
grid.push("#ffffff", "#ffeb3b", "#fff8e1", "#808080", "#777777", "#767676");

describe("brandColors", () => {
  it("is the default palette when no colour was given, as a fresh object", () => {
    const a = brandColors(undefined);
    expect(a).toEqual({ colors: DEFAULT_TOKENS.colors, adjusted: null });
    a.colors.primary = "#000000";
    expect(brandColors(undefined).colors.primary).toBe(
      DEFAULT_TOKENS.colors.primary,
    );
  });

  it("uses a colour that already reads well exactly as chosen", () => {
    const result = brandColors("#1d4ed8");
    expect(result.adjusted).toBeNull();
    expect(result.colors).toEqual(generatePalette("#1d4ed8"));
    expect(result.colors.primary).toBe("#1d4ed8");
  });

  it("moves a colour that is too light to the nearest shade that passes, and says so", () => {
    const result = brandColors("#ffeb3b");
    expect(result.adjusted?.from).toBe("#ffeb3b");
    expect(result.adjusted?.to).not.toBe("#ffeb3b");
    expect(result.colors.primary).toBe(result.adjusted?.to);
    expect(checkContrast(result.colors).passes).toBe(true);
    // Only the primary moved: the rest is the generator's palette.
    const generated = generatePalette("#ffeb3b");
    expect({ ...result.colors, primary: "" }).toEqual({
      ...generated,
      primary: "",
    });
  });

  it("gives a valid palette that passes every AA check for every colour of the grid, and reports an adjustment exactly when the primary moved", () => {
    for (const hex of grid) {
      const { colors, adjusted } = brandColors(hex);
      expect(tokensSchema.shape.colors.safeParse(colors).success, hex).toBe(
        true,
      );
      expect(checkContrast(colors).passes, hex).toBe(true);
      expect(adjusted !== null, hex).toBe(colors.primary !== hex);
      if (adjusted) expect(adjusted).toEqual({ from: hex, to: colors.primary });
    }
  });

  it("is case-insensitive about the input colour only through the schema: the generator lower-cases", () => {
    expect(brandColors("#1D4ED8")).toEqual(brandColors("#1d4ed8"));
  });
});

describe("brandFonts", () => {
  it("uses the mood's default pairing with no name", () => {
    for (const mood of FONT_MOODS) {
      const { fonts, choice } = brandFonts({ fontMood: mood });
      const pairing = fontPairingsByMood(mood)[0]!;
      expect(fonts).toEqual({
        heading: { family: pairing.heading, source: "google" },
        body: { family: pairing.body, source: "google" },
      });
      expect(choice.kind).toBe("none");
    }
  });

  it("uses a listed font for both roles when it suits both, whatever the case", () => {
    const { fonts, choice } = brandFonts({
      fontMood: "classic",
      fontName: "  LORA ",
    });
    expect(fonts.heading).toEqual({ family: "Lora", source: "google" });
    expect(fonts.body).toEqual({ family: "Lora", source: "google" });
    expect(choice.kind).toBe("curated");
  });

  it("uses a heading-only font for headings and the pairing's body, and the reverse", () => {
    const heading = brandFonts({
      fontMood: "classic",
      fontName: "Playfair Display",
    });
    expect(heading.fonts.heading.family).toBe("Playfair Display");
    expect(heading.fonts.body.family).toBe(
      fontPairingsByMood("classic")[0]!.body,
    );
    const body = brandFonts({ fontMood: "classic", fontName: "Crimson Pro" });
    expect(body.fonts.body.family).toBe("Crimson Pro");
    expect(body.fonts.heading.family).toBe(
      fontPairingsByMood("classic")[0]!.heading,
    );
  });

  it("uses an off-mood listed font anyway (the person asked for it)", () => {
    const { fonts } = brandFonts({ fontMood: "playful", fontName: "Lora" });
    expect(fonts.heading.family).toBe("Lora");
  });

  it("never uses a font that is not listed: the mood's pairing instead", () => {
    const { fonts, choice } = brandFonts({
      fontMood: "modern",
      fontName: "Comic Sans MS",
    });
    expect(choice.kind).toBe("unlisted");
    expect(fonts.heading.family).toBe("Inter");
    expect(uncuratedGoogleFonts(fonts)).toEqual([]);
  });

  it("gives a valid, loadable font pair for every listed font in every mood", () => {
    for (const font of CURATED_FONTS) {
      for (const mood of FONT_MOODS) {
        const { fonts } = brandFonts({ fontMood: mood, fontName: font.family });
        expect(
          tokensSchema.shape.fonts.safeParse(fonts).success,
          font.family,
        ).toBe(true);
        for (const role of [fonts.heading, fonts.body]) {
          expect(role.source).toBe("google");
          expect(isCuratedFamily(role.family), role.family).toBe(true);
        }
        expect(uncuratedGoogleFonts(fonts)).toEqual([]);
        expect(googleFontsCssUrl(fonts)).toMatch(
          /^https:\/\/fonts\.googleapis\.com\/css2\?/,
        );
      }
    }
  });
});

describe("brandToTokens", () => {
  it("changes only the colours and the fonts of the default tokens", () => {
    for (const fixture of [bakery, minimal]) {
      const { tokens } = brandToTokens(brandOf(fixture));
      expect(tokensSchema.safeParse(tokens).success).toBe(true);
      expect({ ...tokens, colors: null, fonts: null }).toEqual({
        ...DEFAULT_TOKENS,
        colors: null,
        fonts: null,
      });
    }
  });

  it("never touches the type scale, so a large ratio never meets fluid: false", () => {
    for (const mood of FONT_MOODS) {
      const { tokens } = brandToTokens({
        fontMood: mood,
        brandColor: "#336699",
      });
      expect(tokens.typeScale).toEqual({
        baseSize: 16,
        ratio: 1.25,
        fluid: true,
      });
    }
  });

  it("builds the bakery's tokens: its colour as chosen (it reads well) and its named font", () => {
    const result = brandToTokens(brandOf(bakery));
    expect(result.tokens.colors.primary).toBe("#b45309");
    expect(result.adjusted).toBeNull();
    expect(result.tokens.fonts.heading.family).toBe("Playfair Display");
    expect(result.choice.kind).toBe("curated");
  });

  it("builds the minimal answers' tokens: default colours and the modern pairing", () => {
    const result = brandToTokens(brandOf(minimal));
    expect(result.tokens.colors).toEqual(DEFAULT_TOKENS.colors);
    expect(result.tokens.fonts).toEqual(DEFAULT_TOKENS.fonts);
    expect(result.choice.kind).toBe("none");
  });

  it("is deterministic, returns a fresh object and does not change its input", () => {
    const brand = deepFreeze(brandOf(bakery));
    const a = brandToTokens(brand);
    expect(brandToTokens(brand)).toEqual(a);
    a.tokens.colors.primary = "#000000";
    a.tokens.colors.states.error = "#000000";
    expect(brandToTokens(brand).tokens.colors.primary).toBe("#b45309");
    expect(DEFAULT_TOKENS.colors.states.error).not.toBe("#000000");
  });

  it("makes CSS that carries the brand colour and loads only listed fonts", () => {
    const { tokens } = brandToTokens(brandOf(bakery));
    const css = tokensToCss(tokens);
    expect(css).toContain("#b45309");
    expect(css).toContain("Playfair Display");
  });
});

describe("the starter spec uses the brand", () => {
  const input = {
    siteId: "pending",
    now: "2026-11-26T10:00:00.000Z",
    updatedBy: "u",
  };
  it("stores the tokens made from the brand answers", () => {
    const spec = starterSpec(questionnaireAnswersSchema.parse(bakery), input);
    expect(spec.design.tokens).toEqual(
      brandToTokens(brandOf(bakery), DEFAULT_TEMPLATE).tokens,
    );
    expect(spec.design.tokens.colors.primary).toBe("#b45309");
    expect(spec.design.template).toBe(DEFAULT_TEMPLATE.id);
  });
});

describe("brandPalette: Primary, Secondary, Background and Text", () => {
  it("gives what brandColors gives when only the primary was chosen", () => {
    for (const primary of ["#b45309", "#ffeb3b", "#1a73e8"]) {
      const old = brandColors(primary);
      const result = brandPalette({ brandColor: primary });
      expect(result.colors).toEqual(old.colors);
      expect(result.adjusted.primary ?? null).toEqual(old.adjusted);
    }
  });

  it("is the template's or default palette when no colour was chosen", () => {
    expect(brandPalette({}).colors).toEqual(DEFAULT_TOKENS.colors);
  });

  it("uses a secondary, a background and a text colour exactly as chosen when they read well", () => {
    const { colors, adjusted } = brandPalette({
      brandColor: "#b45309",
      secondaryColor: "#4b5563",
      backgroundColor: "#fffbe6",
      textColor: "#1c1917",
    });
    expect(colors.primary).toBe("#b45309");
    expect(colors.secondary).toBe("#4b5563");
    expect(colors.background).toBe("#fffbe6");
    expect(colors.text).toBe("#1c1917");
    expect(adjusted).toEqual({});
    expect(checkContrast(colors).passes).toBe(true);
  });

  it("applies the colours without a primary, on top of the default palette", () => {
    const { colors } = brandPalette({ secondaryColor: "#4b5563" });
    expect(colors.secondary).toBe("#4b5563");
    expect(colors.primary).toBe(DEFAULT_TOKENS.colors.primary);
  });

  it("moves a secondary that is too light to the nearest passing shade, and says so", () => {
    const { colors, adjusted } = brandPalette({ secondaryColor: "#cccccc" });
    expect(colors.secondary).not.toBe("#cccccc");
    expect(adjusted.secondary?.from).toBe("#cccccc");
    expect(adjusted.secondary?.to).toBe(colors.secondary);
    expect(checkContrast(colors).passes).toBe(true);
  });

  it("moves a text colour that cannot be read on the background", () => {
    const { colors, adjusted } = brandPalette({
      backgroundColor: "#ffffff",
      textColor: "#bbbbbb",
    });
    expect(adjusted.text?.from).toBe("#bbbbbb");
    expect(colors.text).toBe(adjusted.text?.to);
    expect(checkContrast(colors).passes).toBe(true);
  });

  it("uses a dark background as chosen and moves the other colours against it", () => {
    const { colors } = brandPalette({
      brandColor: "#4f9cf9",
      backgroundColor: "#101820",
    });
    expect(colors.background).toBe("#101820");
    expect(checkContrast(colors).passes).toBe(true);
    // The text became light: it has to be read on the dark background.
    expect(colors.text).not.toBe(DEFAULT_TOKENS.colors.text);
  });

  it("always gives a palette that passes the contrast checks, whatever the four colours are", () => {
    for (const bg of ["#ffffff", "#000000", "#777777", "#808080", "#1a73e8"]) {
      for (const secondary of ["#ffffff", "#000000", "#cccccc"]) {
        const { colors } = brandPalette({
          brandColor: "#ffeb3b",
          secondaryColor: secondary,
          backgroundColor: bg,
          textColor: bg,
        });
        expect(checkContrast(colors).passes, `${bg} ${secondary}`).toBe(true);
        expect(
          tokensSchema.safeParse({ ...DEFAULT_TOKENS, colors }).success,
        ).toBe(true);
      }
    }
  });

  it("does not change its input", () => {
    const input = deepFreeze({
      brandColor: "#ffeb3b",
      secondaryColor: "#cccccc",
    });
    expect(() => brandPalette(input)).not.toThrow();
  });
});

describe("brandToTokens with the four colours", () => {
  it("puts every chosen colour in the tokens", () => {
    const { tokens } = brandToTokens({
      fontMood: "modern",
      brandColor: "#b45309",
      secondaryColor: "#4b5563",
      backgroundColor: "#fffbe6",
      textColor: "#1c1917",
    });
    expect(tokens.colors).toMatchObject({
      primary: "#b45309",
      secondary: "#4b5563",
      background: "#fffbe6",
      text: "#1c1917",
    });
    expect(tokensSchema.safeParse(tokens).success).toBe(true);
  });

  it("reports what it moved, by colour", () => {
    const result = brandToTokens({
      fontMood: "modern",
      secondaryColor: "#cccccc",
    });
    expect(result.adjustedColors.secondary?.from).toBe("#cccccc");
  });
});

describe("starterSpec with the four colours", () => {
  it("writes them into the design tokens of a valid spec", () => {
    const answers = questionnaireAnswersSchema.parse({
      ...bakery,
      brand: {
        ...bakery.brand,
        secondaryColor: "#4b5563",
        backgroundColor: "#fffbe6",
        textColor: "#1c1917",
      },
    });
    const spec = starterSpec(answers, {
      siteId: "11111111-1111-4111-8111-111111111111",
      now: "2026-01-01T00:00:00.000Z",
      updatedBy: "22222222-2222-4222-8222-222222222222",
    });
    expect(spec.design.tokens.colors).toMatchObject({
      primary: "#b45309",
      secondary: "#4b5563",
      background: "#fffbe6",
      text: "#1c1917",
    });
  });
});
