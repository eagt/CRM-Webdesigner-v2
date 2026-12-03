import { describe, expect, it } from "vitest";
import {
  brandColourCandidates,
  checkContrast,
  contrastRatio,
  DEFAULT_TEMPLATE,
  findCuratedFont,
  matchScrapedFonts,
  MAX_COLOUR_CANDIDATES,
  scrapedFontCategory,
  scrapedStyleChoiceSchema,
  scrapedStyleTokens,
  suggestScrapedStyle,
  templateTokens,
  tokensSchema,
  type ScrapedColours,
  type ScrapedFont,
  type ScrapedStyleInput,
} from "@/spec";

// P7.5: the scraper only counts colours and fonts (P7.2). Here they are chosen:
// a brand colour snapped to a generated, contrast-checked palette, and fonts
// snapped to the curated list. Pure and deterministic.

const noColours = (): ScrapedColours => ({
  background: [],
  text: [],
  accent: [],
});
const font = (family: string, count: number, googleFonts = false) =>
  ({ family, count, googleFonts }) satisfies ScrapedFont;
const template = templateTokens(DEFAULT_TEMPLATE);

describe("brandColourCandidates", () => {
  it("offers nothing when the site gave no colours", () => {
    expect(brandColourCandidates(noColours())).toEqual([]);
  });

  it("offers the theme colour alone when that is all there is", () => {
    expect(
      brandColourCandidates({ ...noColours(), themeColor: "#1d4ed8" }),
    ).toEqual([{ hex: "#1d4ed8", count: 0, themeColor: true }]);
  });

  it("puts the theme colour first, even when another colour is used more", () => {
    const candidates = brandColourCandidates({
      themeColor: "#1d4ed8",
      background: [{ hex: "#dc2626", count: 30 }],
      text: [{ hex: "#1d4ed8", count: 2 }],
      accent: [],
    });
    expect(candidates.map((c) => c.hex)).toEqual(["#1d4ed8", "#dc2626"]);
    expect(candidates[0]).toEqual({
      hex: "#1d4ed8",
      count: 2,
      themeColor: true,
    });
  });

  it("never offers white, black or greys, and skips a neutral theme colour", () => {
    const candidates = brandColourCandidates({
      themeColor: "#ffffff",
      background: [
        { hex: "#ffffff", count: 90 },
        { hex: "#f3f4f6", count: 40 },
      ],
      text: [
        { hex: "#111111", count: 80 },
        { hex: "#6b7280", count: 30 },
      ],
      accent: [{ hex: "#0f766e", count: 3 }],
    });
    expect(candidates).toEqual([
      { hex: "#0f766e", count: 3, themeColor: false },
    ]);
  });

  it("adds up a colour's uses across backgrounds, text and accents, most used first", () => {
    const candidates = brandColourCandidates({
      background: [{ hex: "#7c3aed", count: 3 }],
      text: [{ hex: "#dc2626", count: 6 }],
      accent: [{ hex: "#7c3aed", count: 4 }],
    });
    expect(candidates).toEqual([
      { hex: "#7c3aed", count: 7, themeColor: false },
      { hex: "#dc2626", count: 6, themeColor: false },
    ]);
  });

  it("breaks a tie by the colour's code, so the order never depends on the input's", () => {
    const a: ScrapedColours = {
      ...noColours(),
      accent: [
        { hex: "#dc2626", count: 5 },
        { hex: "#2563eb", count: 5 },
      ],
    };
    const b: ScrapedColours = {
      ...noColours(),
      accent: [...a.accent].reverse(),
    };
    expect(brandColourCandidates(a)).toEqual(brandColourCandidates(b));
    expect(brandColourCandidates(a).map((c) => c.hex)).toEqual([
      "#2563eb",
      "#dc2626",
    ]);
  });

  it(`offers at most ${MAX_COLOUR_CANDIDATES}`, () => {
    const hues = [
      "#dc2626",
      "#ea580c",
      "#16a34a",
      "#0891b2",
      "#2563eb",
      "#7c3aed",
      "#db2777",
      "#65a30d",
    ];
    const candidates = brandColourCandidates({
      ...noColours(),
      accent: hues.map((hex, i) => ({ hex, count: 10 - i })),
    });
    expect(candidates).toHaveLength(MAX_COLOUR_CANDIDATES);
    expect(candidates.map((c) => c.hex)).toEqual(
      hues.slice(0, MAX_COLOUR_CANDIDATES),
    );
  });

  it("reads upper case and skips anything that is not a 6-digit hex colour", () => {
    const candidates = brandColourCandidates({
      themeColor: "red",
      background: [{ hex: "#1D4ED8", count: 2 }],
      text: [{ hex: "#12345", count: 9 }],
      accent: [{ hex: "rgb(1,2,3)", count: 9 }],
    });
    expect(candidates).toEqual([
      { hex: "#1d4ed8", count: 2, themeColor: false },
    ]);
  });
});

describe("scrapedFontCategory", () => {
  it.each([
    ["Lora", "serif"],
    ["Inter", "sans-serif"],
    ["Georgia", "serif"],
    ["Times New Roman", "serif"],
    ["Roboto Slab", "serif"],
    ["Noto Serif Display", "serif"],
    ["Acme Garamond Pro", "serif"],
    ["Open Sans", "sans-serif"],
    ["PT Sans", "sans-serif"],
    ["Helvetica Neue", "sans-serif"],
    ["Courier New", "sans-serif"],
    ["Brand Face", "sans-serif"],
  ] as const)("%s is %s", (family, category) => {
    expect(scrapedFontCategory(family)).toBe(category);
  });
});

describe("matchScrapedFonts", () => {
  it("keeps the template's fonts when the site gave none", () => {
    expect(matchScrapedFonts([])).toEqual({
      heading: {
        kind: "template",
        source: null,
        family: template.fonts.heading.family,
      },
      body: {
        kind: "template",
        source: null,
        family: template.fonts.body.family,
      },
    });
  });

  it("uses a listed family as it is, for both roles when it is the only one", () => {
    expect(matchScrapedFonts([font("lora", 12, true)])).toEqual({
      heading: { kind: "source", source: "lora", family: "Lora" },
      body: { kind: "source", source: "lora", family: "Lora" },
    });
  });

  it("matches an unlisted sans-serif to the listed sans pairing that uses one family", () => {
    const fonts = matchScrapedFonts([font("Open Sans", 20)]);
    expect(fonts.heading).toEqual({
      kind: "nearest",
      why: "unlisted",
      source: "Open Sans",
      family: "Inter",
      category: "sans-serif",
    });
    expect(fonts.body.family).toBe("Inter");
  });

  it("matches an unlisted serif to a serif family", () => {
    const fonts = matchScrapedFonts([font("Georgia", 20)]);
    expect(fonts.heading.family).toBe("EB Garamond");
    expect(fonts.body.family).toBe("EB Garamond");
    expect(findCuratedFont(fonts.body.family)?.category).toBe("serif");
  });

  it("reads the most used family as the body and the next as the headings", () => {
    const fonts = matchScrapedFonts([
      font("Open Sans", 30),
      font("Playfair Display", 8, true),
    ]);
    expect(fonts.heading).toEqual({
      kind: "source",
      source: "Playfair Display",
      family: "Playfair Display",
    });
    // The listed pairing with that heading and a sans body.
    expect(fonts.body).toMatchObject({
      kind: "nearest",
      why: "unlisted",
      source: "Open Sans",
      family: "Source Sans 3",
    });
  });

  it("replaces a listed family that is not offered for the role it was used in", () => {
    // Lato is listed for body text only; used here for headings.
    const fonts = matchScrapedFonts([
      font("Source Sans 3", 30),
      font("Lato", 10),
    ]);
    expect(fonts.body).toEqual({
      kind: "source",
      source: "Source Sans 3",
      family: "Source Sans 3",
    });
    expect(fonts.heading).toMatchObject({
      kind: "nearest",
      why: "role",
      source: "Lato",
      category: "sans-serif",
    });
    expect(findCuratedFont(fonts.heading.family)?.roles).toContain("heading");
  });

  it("matches a serif heading over a sans body by category when neither is listed", () => {
    const fonts = matchScrapedFonts([
      font("Roboto", 30),
      font("Roboto Slab", 10),
    ]);
    expect(findCuratedFont(fonts.heading.family)?.category).toBe("serif");
    expect(findCuratedFont(fonts.body.family)?.category).toBe("sans-serif");
  });

  it("orders equal counts as given and gives the same answer every time", () => {
    const input = [font("Open Sans", 5), font("Merriweather", 5)];
    expect(matchScrapedFonts(input)).toEqual(matchScrapedFonts(input));
    expect(matchScrapedFonts(input).body.source).toBe("Open Sans");
  });

  it("only ever returns listed families", () => {
    const fonts = matchScrapedFonts([
      font("Comic Sans MS", 9),
      font("Wingdings Display", 3),
    ]);
    expect(findCuratedFont(fonts.heading.family)).toBeDefined();
    expect(findCuratedFont(fonts.body.family)).toBeDefined();
  });
});

describe("scrapedStyleChoiceSchema", () => {
  const valid = {
    brandColor: "#1d4ed8",
    headingFont: "Playfair Display",
    bodyFont: "Source Sans 3",
  };

  it("accepts a colour or none, and listed fonts in roles they are offered for", () => {
    expect(scrapedStyleChoiceSchema.safeParse(valid).success).toBe(true);
    expect(
      scrapedStyleChoiceSchema.safeParse({ ...valid, brandColor: null })
        .success,
    ).toBe(true);
  });

  it.each([
    ["a colour that is not hex", { brandColor: "blue" }],
    ["an unlisted font", { bodyFont: "Open Sans" }],
    ["a body-only font as the heading", { headingFont: "Lato" }],
    ["a heading-only font as the body", { bodyFont: "Playfair Display" }],
    ["a family in the wrong case", { bodyFont: "inter" }],
  ])("refuses %s", (_, change) => {
    expect(
      scrapedStyleChoiceSchema.safeParse({ ...valid, ...change }).success,
    ).toBe(false);
  });

  it("refuses extra keys", () => {
    expect(
      scrapedStyleChoiceSchema.safeParse({ ...valid, theme: "dark" }).success,
    ).toBe(false);
  });
});

describe("scrapedStyleTokens", () => {
  it("falls back to the template's palette when no colour was chosen", () => {
    const { tokens, adjusted } = scrapedStyleTokens({
      brandColor: null,
      headingFont: template.fonts.heading.family,
      bodyFont: template.fonts.body.family,
    });
    expect(tokens).toEqual(template);
    expect(adjusted).toBeNull();
  });

  it("builds the palette from the brand colour and keeps the rest of the template", () => {
    const { tokens, adjusted, contrast } = scrapedStyleTokens({
      brandColor: "#1D4ED8",
      headingFont: "Lora",
      bodyFont: "Lora",
    });
    expect(tokens.colors.primary).toBe("#1d4ed8");
    expect(tokens.colors.background).not.toBe(template.colors.background);
    expect(tokens.fonts).toEqual({
      heading: { family: "Lora", source: "google" },
      body: { family: "Lora", source: "google" },
    });
    expect(tokens.typeScale).toEqual(template.typeScale);
    expect(tokens.spacing).toEqual(template.spacing);
    expect(tokens.radius).toBe(template.radius);
    expect(tokens.darkColors).toBeUndefined();
    expect(adjusted).toBeNull();
    expect(contrast.passes).toBe(true);
    expect(tokensSchema.safeParse(tokens).success).toBe(true);
  });

  it("darkens a brand colour too light to read, and says so", () => {
    const { tokens, adjusted, contrast } = scrapedStyleTokens({
      brandColor: "#facc15",
      headingFont: "Inter",
      bodyFont: "Inter",
    });
    expect(adjusted).toEqual({ from: "#facc15", to: tokens.colors.primary });
    expect(tokens.colors.primary).not.toBe("#facc15");
    expect(
      contrastRatio(tokens.colors.primary, tokens.colors.background),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrast.passes).toBe(true);
    expect(checkContrast(tokens.colors).passes).toBe(true);
  });

  it("refuses a choice the schema refuses", () => {
    expect(() =>
      scrapedStyleTokens({
        brandColor: null,
        headingFont: "Open Sans",
        bodyFont: "Inter",
      }),
    ).toThrow();
  });
});

describe("suggestScrapedStyle", () => {
  const site: ScrapedStyleInput = {
    colours: {
      themeColor: "#ffffff",
      background: [
        { hex: "#ffffff", count: 40 },
        { hex: "#facc15", count: 9 },
      ],
      text: [{ hex: "#1f2937", count: 30 }],
      accent: [{ hex: "#0f766e", count: 4 }],
    },
    fonts: [font("Open Sans", 30), font("Playfair Display", 8, true)],
  };

  it("chooses the most used brand colour and the matched fonts", () => {
    const suggestion = suggestScrapedStyle(site);
    expect(suggestion.candidates.map((c) => c.hex)).toEqual([
      "#facc15",
      "#0f766e",
    ]);
    expect(suggestion.choice).toEqual({
      brandColor: "#facc15",
      headingFont: "Playfair Display",
      bodyFont: "Source Sans 3",
    });
    expect(scrapedStyleChoiceSchema.safeParse(suggestion.choice).success).toBe(
      true,
    );
  });

  it("suggests the template's colours and fonts for a site that gave none", () => {
    const suggestion = suggestScrapedStyle({ colours: noColours(), fonts: [] });
    expect(suggestion.candidates).toEqual([]);
    expect(suggestion.choice).toEqual({
      brandColor: null,
      headingFont: template.fonts.heading.family,
      bodyFont: template.fonts.body.family,
    });
  });

  it("is deterministic", () => {
    expect(suggestScrapedStyle(site)).toEqual(suggestScrapedStyle(site));
  });
});
