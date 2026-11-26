import { describe, expect, it } from "vitest";
import {
  BASE_SIZE_MAX,
  BASE_SIZE_MIN,
  BUTTON_STYLES,
  createDefaultTokens,
  DEFAULT_TOKENS,
  FONT_FAMILY_MAX_LENGTH,
  FONT_SOURCES,
  MOTION_STEPS,
  RADIUS_STEPS,
  SHADOW_STEPS,
  siteSpecSchema,
  SPACING_SCALE,
  specBlocks,
  TYPE_SCALE_RATIO_NAMES,
  TYPE_SCALE_RATIOS,
  tokensSchema,
} from "@/spec";
import { at, brokenSpec, validSpec, type Json } from "./helpers";

// P2.1: the design token schema, its scales and its defaults.

/** Tokens from the valid fixture, edited by `edit`. */
function tokens(edit?: (tokens: Json) => void): Json {
  const copy = structuredClone(at(validSpec(), "design", "tokens"));
  edit?.(copy);
  return copy;
}

/** Issue paths of `value` against the tokens schema, joined with dots. */
function paths(value: unknown): string[] {
  const result = tokensSchema.safeParse(value);
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.path.join("."));
}

describe("the scales", () => {
  it("the spacing scale is 4, 8, 16, 24, 32, 48, 64, 96", () => {
    expect([...SPACING_SCALE]).toEqual([4, 8, 16, 24, 32, 48, 64, 96]);
  });

  it("every spacing step is on the 4px grid, and only the first is not on the 8px grid", () => {
    expect(SPACING_SCALE.every((step) => step % 4 === 0)).toBe(true);
    expect(SPACING_SCALE.filter((step) => step % 8 !== 0)).toEqual([4]);
  });

  it("type ratios increase, lie between 1 and 2, and each has a name", () => {
    const ratios = [...TYPE_SCALE_RATIOS];
    expect(ratios).toEqual([...ratios].sort((a, b) => a - b));
    expect(new Set(ratios).size).toBe(ratios.length);
    expect(ratios.every((ratio) => ratio > 1 && ratio < 2)).toBe(true);
    expect(Object.keys(TYPE_SCALE_RATIO_NAMES).map(Number)).toEqual(ratios);
  });

  it("the body size never drops below 16px", () => {
    expect(BASE_SIZE_MIN).toBe(16);
    expect(BASE_SIZE_MAX).toBeGreaterThanOrEqual(BASE_SIZE_MIN);
  });

  it("every step list starts with its plainest value", () => {
    expect(RADIUS_STEPS[0]).toBe("none");
    expect(SHADOW_STEPS[0]).toBe("none");
    expect(MOTION_STEPS[0]).toBe("none");
  });
});

describe("tokensSchema accepts", () => {
  it("the tokens of the valid fixture, unchanged", () => {
    const value = tokens();
    expect(tokensSchema.parse(value)).toEqual(value);
  });

  it.each([...TYPE_SCALE_RATIOS])("the ratio %s", (ratio) => {
    const value = tokens((t) => {
      at(t, "typeScale").ratio = ratio;
    });
    expect(paths(value)).toEqual([]);
  });

  it.each([BASE_SIZE_MIN, 17, BASE_SIZE_MAX])("a body size of %ipx", (size) => {
    const value = tokens((t) => {
      at(t, "typeScale").baseSize = size;
    });
    expect(paths(value)).toEqual([]);
  });

  it.each(RADIUS_STEPS)("the radius %s", (radius) => {
    expect(paths(tokens((t) => (t.radius = radius)))).toEqual([]);
  });

  it.each(SHADOW_STEPS)("the shadow %s", (shadow) => {
    expect(paths(tokens((t) => (t.shadows = shadow)))).toEqual([]);
  });

  it.each(BUTTON_STYLES)("the button style %s", (style) => {
    expect(paths(tokens((t) => (t.buttonStyle = style)))).toEqual([]);
  });

  it.each(MOTION_STEPS)("the motion %s", (motion) => {
    expect(paths(tokens((t) => (t.motion = motion)))).toEqual([]);
  });

  it.each(FONT_SOURCES)("the font source %s", (source) => {
    const value = tokens((t) => {
      at(t, "fonts", "body").source = source;
    });
    expect(paths(value)).toEqual([]);
  });

  it.each([
    "Inter",
    "Playfair Display",
    "Source Sans 3",
    "M PLUS 1p",
    "Roboto-Slab",
    "A",
    "7",
    "x".repeat(FONT_FAMILY_MAX_LENGTH),
  ])("the font family %j", (family) => {
    const value = tokens((t) => {
      at(t, "fonts", "heading").family = family;
    });
    expect(paths(value)).toEqual([]);
  });

  it("an upper-case hex colour", () => {
    const value = tokens((t) => {
      at(t, "colors").primary = "#1D4ED8";
    });
    expect(paths(value)).toEqual([]);
  });
});

describe("tokensSchema rejects, with the path of the offending value", () => {
  it.each([
    ["a ratio that is not in the list", ["typeScale", "ratio"], 1.3],
    ["a ratio of 1", ["typeScale", "ratio"], 1],
    ["a ratio as text", ["typeScale", "ratio"], "1.25"],
    ["a ratio above the list", ["typeScale", "ratio"], 2],
    ["a fractional body size", ["typeScale", "baseSize"], 17.5],
    ["a body size under 16", ["typeScale", "baseSize"], 15],
    ["a body size over 24", ["typeScale", "baseSize"], 25],
    ["a body size as text", ["typeScale", "baseSize"], "16"],
    ["an unknown motion", ["motion"], "wild"],
    ["motion as a boolean", ["motion"], true],
    ["a raw CSS radius", ["radius"], "8px"],
    ["a font family with a quote", ["fonts", "body", "family"], 'Open "Sans"'],
    [
      "a font family that closes a CSS rule",
      ["fonts", "heading", "family"],
      "Inter; } body { display: none",
    ],
    ["a font family with a slash", ["fonts", "body", "family"], "Inter/Bold"],
    [
      "a font family that starts with a space",
      ["fonts", "body", "family"],
      " Inter",
    ],
    [
      "a font family that ends with a hyphen",
      ["fonts", "body", "family"],
      "Inter-",
    ],
    ["a font family with a new line", ["fonts", "body", "family"], "In\nter"],
    ["a font family with an accent", ["fonts", "body", "family"], "Raleway é"],
    [
      "a font family that is too long",
      ["fonts", "body", "family"],
      "x".repeat(FONT_FAMILY_MAX_LENGTH + 1),
    ],
    ["an empty font family", ["fonts", "heading", "family"], ""],
    ["a font source that is a URL", ["fonts", "body", "source"], "https://x.y"],
  ] as [string, string[], unknown][])("%s", (_name, path, value) => {
    const bad = tokens((t) => {
      at(t, ...path.slice(0, -1))[path[path.length - 1]!] = value;
    });
    expect(paths(bad)).toEqual([path.join(".")]);
  });

  it("a missing motion", () => {
    const bad = tokens((t) => {
      delete t.motion;
    });
    expect(paths(bad)).toEqual(["motion"]);
  });

  it("an unknown token key", () => {
    const bad = tokens((t) => {
      t.animation = "subtle";
    });
    expect(paths(bad)).toEqual([""]);
  });

  it("an unknown key inside the type scale", () => {
    const bad = tokens((t) => {
      at(t, "typeScale").lineHeight = 1.5;
    });
    expect(paths(bad)).toEqual(["typeScale"]);
  });
});

describe("the spacing scale is fixed", () => {
  const bad = (scale: unknown) =>
    tokens((t) => {
      at(t, "spacing").scale = scale;
    });

  it.each([
    ["a missing step", [4, 8, 16, 24, 32, 48, 64]],
    ["an extra step", [4, 8, 16, 24, 32, 48, 64, 96, 128]],
    ["an added in-between step", [4, 8, 12, 16, 24, 32, 48, 64, 96]],
    ["a different step", [4, 8, 16, 24, 32, 48, 64, 100]],
    ["a reordered scale", [8, 4, 16, 24, 32, 48, 64, 96]],
    ["a reversed scale", [...SPACING_SCALE].reverse()],
    ["a fractional step", [4.5, 8, 16, 24, 32, 48, 64, 96]],
    ["steps as text", ["4", "8", "16", "24", "32", "48", "64", "96"]],
    ["an empty scale", []],
    ["a number", 8],
    ["null", null],
  ])("rejects %s at spacing.scale", (_name, scale) => {
    expect(paths(bad(scale))).toEqual(["spacing.scale"]);
  });

  it("rejects a missing scale", () => {
    const value = tokens((t) => {
      delete at(t, "spacing").scale;
    });
    expect(paths(value)).toEqual(["spacing.scale"]);
  });

  it("names the fixed scale in the message", () => {
    const result = tokensSchema.safeParse(bad([4, 8]));
    expect(result.error?.issues[0]?.message).toBe(
      "The spacing scale is fixed: 4, 8, 16, 24, 32, 48, 64, 96",
    );
  });

  it("accepts a scale that is a separate copy of the constant", () => {
    expect(paths(bad([...SPACING_SCALE]))).toEqual([]);
  });
});

describe("the tokens inside a whole spec", () => {
  it("are reported under design.tokens", () => {
    const spec = brokenSpec((s) => {
      at(s, "design", "tokens").motion = "wild";
    });
    const result = siteSpecSchema.safeParse(spec);
    expect(result.error?.issues.map((i) => i.path.join("."))).toEqual([
      "design.tokens.motion",
    ]);
  });

  it("are the same schema as specBlocks.tokens", () => {
    expect(specBlocks.tokens).toBe(tokensSchema);
  });
});

describe("DEFAULT_TOKENS", () => {
  it("pass the token schema, and parse to exactly themselves (no defaults are applied)", () => {
    expect(tokensSchema.parse(DEFAULT_TOKENS)).toEqual(DEFAULT_TOKENS);
  });

  it("make a valid spec when put in the fixture", () => {
    const spec = brokenSpec((s) => {
      at(s, "design").tokens = createDefaultTokens();
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it("use the fixed spacing scale, a 16px body, a listed ratio and fluid type", () => {
    expect(DEFAULT_TOKENS.spacing.scale).toEqual([...SPACING_SCALE]);
    expect(DEFAULT_TOKENS.typeScale.baseSize).toBe(16);
    expect(TYPE_SCALE_RATIOS).toContain(DEFAULT_TOKENS.typeScale.ratio);
    expect(DEFAULT_TOKENS.typeScale.fluid).toBe(true);
  });

  it("write every colour as a lower-case 6-digit hex", () => {
    const { colors } = DEFAULT_TOKENS;
    for (const value of [
      colors.primary,
      colors.secondary,
      colors.background,
      colors.text,
      ...Object.values(colors.states),
    ]) {
      expect(value).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("are deeply frozen, so a shared default cannot be edited", () => {
    expect(Object.isFrozen(DEFAULT_TOKENS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_TOKENS.colors)).toBe(true);
    expect(Object.isFrozen(DEFAULT_TOKENS.colors.states)).toBe(true);
    expect(Object.isFrozen(DEFAULT_TOKENS.fonts.heading)).toBe(true);
    expect(Object.isFrozen(DEFAULT_TOKENS.spacing.scale)).toBe(true);
    expect(() => {
      DEFAULT_TOKENS.colors.primary = "#000000";
    }).toThrow(TypeError);
    expect(() => {
      DEFAULT_TOKENS.spacing.scale.push(4 as never);
    }).toThrow(TypeError);
  });

  it("createDefaultTokens returns an equal, editable and independent copy", () => {
    const copy = createDefaultTokens();
    expect(copy).toEqual(DEFAULT_TOKENS);
    expect(copy).not.toBe(DEFAULT_TOKENS);
    expect(Object.isFrozen(copy)).toBe(false);
    copy.colors.primary = "#000000";
    copy.fonts.heading.family = "Changed";
    expect(DEFAULT_TOKENS.colors.primary).not.toBe("#000000");
    expect(DEFAULT_TOKENS.fonts.heading.family).toBe("Inter");
    expect(createDefaultTokens()).toEqual(DEFAULT_TOKENS);
  });

  it("are not applied when a key is missing", () => {
    const spec = brokenSpec((s) => {
      delete at(s, "design", "tokens").motion;
    });
    const result = siteSpecSchema.safeParse(spec);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join("."))).toEqual([
      "design.tokens.motion",
    ]);
  });
});
