import { describe, expect, it } from "vitest";
import {
  createDefaultTokens,
  DEFAULT_TOKENS,
  generatePalette,
  PALETTE_CONTRAST,
  siteSpecSchema,
  tokensSchema,
  type Palette,
} from "@/spec";
import {
  contrastRatio,
  hexToOklch,
  oklabDistance,
  oklchToHex,
  toHex,
} from "@/spec/color";
import { at, brokenSpec } from "./helpers";

// P2.2: the palette generator, one primary colour -> the whole colours block.

const colorsSchema = tokensSchema.shape.colors;

/** Every colour of a palette except the primary, with its role. */
function derived(palette: Palette): [string, string][] {
  return [
    ["secondary", palette.secondary],
    ["background", palette.background],
    ["text", palette.text],
    ...Object.entries(palette.states).map(([name, hex]): [string, string] => [
      `states.${name}`,
      hex,
    ]),
  ];
}

/** The 4,096 colours on a 17-step grid, including #000000 and #ffffff. */
const grid: string[] = [];
for (let r = 0; r < 256; r += 17) {
  for (let g = 0; g < 256; g += 17) {
    for (let b = 0; b < 256; b += 17) grid.push(toHex([r, g, b]));
  }
}

/** The grid and its palettes, made once for the sweep tests below. */
const sweep = grid.map((primary) => ({
  primary,
  palette: generatePalette(primary),
}));

/** Primaries picked by hand for the edge cases. */
const edgeCases: [string, string][] = [
  ["black", "#000000"],
  ["white", "#ffffff"],
  ["mid grey", "#808080"],
  ["near black", "#010101"],
  ["near white", "#fefefe"],
  ["very light yellow", "#ffffcc"],
  ["pure yellow", "#ffff00"],
  ["pure red", "#ff0000"],
  ["pure green", "#00ff00"],
  ["pure blue", "#0000ff"],
  ["very dark blue", "#000033"],
  ["the default primary", "#1d4ed8"],
  ["a state colour (success)", "#188038"],
];

/** A sweep of hues at three lightnesses and chromas, as hex. */
const hueSweep: string[] = [];
for (let hue = 0; hue < 360; hue += 5) {
  for (const [l, c] of [
    [0.2, 0.05],
    [0.5, 0.15],
    [0.8, 0.12],
    [0.95, 0.04],
  ]) {
    hueSweep.push(oklchToHex({ l, c, h: hue }));
  }
}

describe("generatePalette: the result is a valid colours block", () => {
  it.each(edgeCases)("%s", (_name, primary) => {
    expect(colorsSchema.safeParse(generatePalette(primary)).success).toBe(true);
  });

  it("for every colour of the 4,096-colour grid", () => {
    for (const { palette } of sweep) {
      expect(colorsSchema.safeParse(palette).success).toBe(true);
    }
  });

  it("for a sweep of 72 hues at four lightness and chroma levels", () => {
    for (const primary of hueSweep) {
      expect(colorsSchema.safeParse(generatePalette(primary)).success).toBe(
        true,
      );
    }
  });

  it("fits in a full token block and in a full site spec", () => {
    const palette = generatePalette("#c2410c");
    expect(
      tokensSchema.safeParse({ ...createDefaultTokens(), colors: palette })
        .success,
    ).toBe(true);

    const spec = brokenSpec((draft) => {
      at(draft, "design", "tokens").colors = palette;
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it("has exactly the keys the schema has (no more, no fewer)", () => {
    const palette = generatePalette("#1d4ed8");
    expect(Object.keys(palette).sort()).toEqual(
      Object.keys(DEFAULT_TOKENS.colors).sort(),
    );
    expect(Object.keys(palette.states).sort()).toEqual(
      Object.keys(DEFAULT_TOKENS.colors.states).sort(),
    );
  });

  it("writes lower-case hex", () => {
    for (const { palette } of sweep.slice(0, 500)) {
      for (const [, hex] of [
        ["primary", palette.primary],
        ...derived(palette),
      ]) {
        expect(hex).toBe(hex.toLowerCase());
      }
    }
  });
});

describe("generatePalette: deterministic and side-effect free", () => {
  it("the same primary gives the same palette, call after call", () => {
    const first = generatePalette("#1d4ed8");
    for (let i = 0; i < 5; i++)
      expect(generatePalette("#1d4ed8")).toEqual(first);
  });

  it("upper and lower case give one palette", () => {
    for (const primary of [
      "#1D4ED8",
      "#FFEB3B",
      "#AbCdEf",
      "#FFFFFF",
      "#000000",
    ]) {
      expect(generatePalette(primary)).toEqual(
        generatePalette(primary.toLowerCase()),
      );
    }
  });

  it("returns a fresh object each time, not frozen, so the caller may edit it", () => {
    const a = generatePalette("#1d4ed8");
    const b = generatePalette("#1d4ed8");
    expect(a).not.toBe(b);
    expect(a.states).not.toBe(b.states);
    expect(Object.isFrozen(a)).toBe(false);
    a.text = "#000000";
    expect(generatePalette("#1d4ed8").text).not.toBe("#000000");
  });

  it("two different primaries do not all give one palette", () => {
    const palettes = new Set(
      sweep.map(({ palette }) => JSON.stringify(palette)),
    );
    expect(palettes.size).toBeGreaterThan(1000);
  });
});

describe("generatePalette: the primary", () => {
  it("is the colour that was given, lower-cased and otherwise unchanged", () => {
    for (const { primary, palette } of sweep)
      expect(palette.primary).toBe(primary);
    expect(generatePalette("#1A73E8").primary).toBe("#1a73e8");
  });
});

describe("generatePalette: documented contrast on the background", () => {
  it("text has at least 14:1, secondary at least 6:1, every state at least 4.8:1 (whole grid)", () => {
    expect(PALETTE_CONTRAST).toEqual({ text: 14, secondary: 6, state: 4.8 });
    for (const { primary, palette } of sweep) {
      const on = (hex: string) => contrastRatio(hex, palette.background);
      const failures = [
        on(palette.text) >= PALETTE_CONTRAST.text ? null : `${primary} text`,
        on(palette.secondary) >= PALETTE_CONTRAST.secondary
          ? null
          : `${primary} secondary`,
        ...Object.entries(palette.states).map(([name, hex]) =>
          on(hex) >= PALETTE_CONTRAST.state ? null : `${primary} ${name}`,
        ),
      ].filter(Boolean);
      expect(failures).toEqual([]);
    }
  });

  it("the same holds for the hand-picked edge cases and the hue sweep", () => {
    for (const primary of [...edgeCases.map(([, hex]) => hex), ...hueSweep]) {
      const palette = generatePalette(primary);
      const on = (hex: string) => contrastRatio(hex, palette.background);
      expect(on(palette.text)).toBeGreaterThanOrEqual(PALETTE_CONTRAST.text);
      expect(on(palette.secondary)).toBeGreaterThanOrEqual(
        PALETTE_CONTRAST.secondary,
      );
      for (const hex of Object.values(palette.states)) {
        expect(on(hex)).toBeGreaterThanOrEqual(PALETTE_CONTRAST.state);
      }
    }
  });

  it("every colour used as text passes WCAG AA (4.5:1) on the background", () => {
    for (const { palette } of sweep) {
      for (const [, hex] of derived(palette).filter(
        ([name]) => name !== "background",
      )) {
        expect(contrastRatio(hex, palette.background)).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    }
  });

  it("text is darker than secondary on the background, for every primary", () => {
    for (const { palette } of sweep) {
      expect(contrastRatio(palette.text, palette.background)).toBeGreaterThan(
        contrastRatio(palette.secondary, palette.background),
      );
    }
  });

  it("the targets are not wasted: the colours are the lightest that pass, not black", () => {
    // Within a few percent of the target, not far above it, for a normal brand colour.
    const palette = generatePalette("#1d4ed8");
    const on = (hex: string) => contrastRatio(hex, palette.background);
    expect(on(palette.text)).toBeLessThan(PALETTE_CONTRAST.text * 1.1);
    expect(on(palette.secondary)).toBeLessThan(
      PALETTE_CONTRAST.secondary * 1.1,
    );
    for (const hex of Object.values(palette.states)) {
      expect(on(hex)).toBeLessThan(PALETTE_CONTRAST.state * 1.1);
    }
  });
});

describe("generatePalette: the background", () => {
  it("is a light tint: lightness at least 0.98 and nearly white, for every primary", () => {
    for (const { palette } of sweep) {
      expect(hexToOklch(palette.background).l).toBeGreaterThan(0.98);
      expect(contrastRatio(palette.background, "#ffffff")).toBeLessThan(1.1);
    }
  });

  it("is neutral for a grey primary and carries the hue of a saturated one", () => {
    const grey = hexToOklch(generatePalette("#808080").background);
    expect(grey.c).toBe(0);

    for (const primary of ["#1d4ed8", "#d93025", "#188038"]) {
      const hue = hexToOklch(primary).h;
      const tint = hexToOklch(generatePalette(primary).background);
      expect(tint.c).toBeGreaterThan(0.002);
      const gap = Math.abs(tint.h - hue);
      expect(Math.min(gap, 360 - gap)).toBeLessThan(15);
    }
  });
});

describe("generatePalette: relationships between the colours", () => {
  it("the four states are clearly different from each other (at least 0.15 in OKLab), for every primary", () => {
    for (const { palette } of sweep) {
      const states = Object.values(palette.states);
      for (let i = 0; i < states.length; i++) {
        for (let j = i + 1; j < states.length; j++) {
          expect(oklabDistance(states[i], states[j])).toBeGreaterThanOrEqual(
            0.15,
          );
        }
      }
    }
  });

  it("the states do not depend on the brand beyond a hair: they keep their meaning", () => {
    // The background tint differs by a hair between primaries, so a state may
    // move by a rounding step, but never to another hue.
    const reference = generatePalette("#808080").states;
    for (const { palette } of sweep) {
      for (const name of ["success", "warning", "error", "info"] as const) {
        expect(
          oklabDistance(palette.states[name], reference[name]),
        ).toBeLessThan(0.03);
      }
    }
  });

  it("a state differs from the primary by at least 0.05 unless the primary's hue is within 25 degrees of that state's", () => {
    const hues = { success: 145, warning: 75, error: 27, info: 250 };
    let compared = 0;
    for (const { primary, palette } of sweep) {
      const brand = hexToOklch(primary);
      for (const [name, hex] of Object.entries(palette.states)) {
        const stateHue = hues[name as keyof typeof hues];
        const gap = Math.abs(brand.h - stateHue);
        const near = brand.c >= 0.03 && Math.min(gap, 360 - gap) <= 25;
        if (near) continue;
        compared++;
        expect(oklabDistance(hex, primary)).toBeGreaterThanOrEqual(0.05);
      }
    }
    expect(compared).toBeGreaterThan(10_000);
  });

  it("text and secondary are clearly different from each other, and from the background", () => {
    for (const { palette } of sweep) {
      expect(oklabDistance(palette.text, palette.secondary)).toBeGreaterThan(
        0.1,
      );
      expect(oklabDistance(palette.text, palette.background)).toBeGreaterThan(
        0.5,
      );
      expect(
        oklabDistance(palette.secondary, palette.background),
      ).toBeGreaterThan(0.3);
    }
  });

  it("text and secondary keep the primary's hue when the primary has colour", () => {
    for (const primary of ["#1d4ed8", "#d93025", "#188038", "#7c3aed"]) {
      const hue = hexToOklch(primary).h;
      const palette = generatePalette(primary);
      for (const hex of [palette.text, palette.secondary]) {
        const gap = Math.abs(hexToOklch(hex).h - hue);
        expect(Math.min(gap, 360 - gap)).toBeLessThan(15);
      }
    }
  });

  it("a grey primary gives grey text and grey secondary", () => {
    const palette = generatePalette("#808080");
    expect(hexToOklch(palette.text).c).toBe(0);
    expect(hexToOklch(palette.secondary).c).toBe(0);
  });
});

describe("generatePalette: extremes never throw and stay usable", () => {
  it.each([
    ["#000000"],
    ["#ffffff"],
    ["#000001"],
    ["#fffffe"],
    ["#ff00ff"],
    ["#00ffff"],
  ])("%s", (primary) => {
    const palette = generatePalette(primary);
    expect(palette.primary).toBe(primary);
    expect(
      contrastRatio(palette.text, palette.background),
    ).toBeGreaterThanOrEqual(14);
    // A primary that is white on a near-white page is the contrast checker's
    // (P2.3) problem, not the generator's: it is returned as chosen.
    expect(palette.primary).toBe(primary);
  });

  it("never throws for any colour of the grid, the sweep or the edge cases", () => {
    // The grid's palettes were all made when this file loaded (`sweep`): a
    // throw there fails the whole file, so they are not made a second time
    // here (4,096 more calls, about 5 s, which was Vitest's default limit and
    // made this test fail at random on a busy machine).
    expect(sweep).toHaveLength(grid.length);
    for (const primary of [...hueSweep, ...edgeCases.map(([, hex]) => hex)]) {
      expect(() => generatePalette(primary)).not.toThrow();
    }
  });
});

describe("generatePalette: input that is not a 6-digit hex colour", () => {
  it.each([
    "",
    "#fff",
    "1d4ed8",
    "#1d4ed",
    "#1d4ed8ff",
    "#zzzzzz",
    "blue",
    " #1d4ed8",
  ])("throws a RangeError for %j", (bad) => {
    expect(() => generatePalette(bad)).toThrow(RangeError);
  });

  it("throws a RangeError for a value that is not a string", () => {
    expect(() => generatePalette(undefined as unknown as string)).toThrow(
      RangeError,
    );
    expect(() => generatePalette(0x1d4ed8 as unknown as string)).toThrow(
      RangeError,
    );
  });
});

describe("DEFAULT_TOKENS.colors and the generator", () => {
  it("have the same shape: the generator's output can replace the defaults key for key", () => {
    const generated = generatePalette(DEFAULT_TOKENS.colors.primary);
    const shape = (value: unknown): unknown =>
      typeof value === "object" && value !== null
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, child]) => [key, shape(child)]),
          )
        : typeof value;
    expect(shape(generated)).toEqual(shape(DEFAULT_TOKENS.colors));
  });

  it("the default primary is the generator's primary for it", () => {
    expect(generatePalette(DEFAULT_TOKENS.colors.primary).primary).toBe(
      DEFAULT_TOKENS.colors.primary,
    );
  });

  // The P2.1 note "left for later": the defaults pass AA, now proven by code
  // instead of by hand. The enforced check on a stored spec is P2.3.
  it("every default text colour passes AA (4.5:1) on the default background", () => {
    const { background, text, secondary, states } = DEFAULT_TOKENS.colors;
    const on = (hex: string) => contrastRatio(hex, background);
    expect(on(text)).toBeGreaterThanOrEqual(PALETTE_CONTRAST.text);
    expect(on(secondary)).toBeGreaterThanOrEqual(PALETTE_CONTRAST.secondary);
    for (const hex of Object.values(states))
      expect(on(hex)).toBeGreaterThanOrEqual(4.5);
  });

  it("the default primary passes AA on the default background and carries white text (a solid button)", () => {
    const { primary, background } = DEFAULT_TOKENS.colors;
    expect(contrastRatio(primary, background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(primary, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});
