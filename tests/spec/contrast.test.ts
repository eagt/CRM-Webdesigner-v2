import { describe, expect, it, vi } from "vitest";
import {
  adjustColors,
  adjustShade,
  checkContrast,
  CONTRAST_CODES,
  CONTRAST_REQUIREMENTS,
  contrastRatio,
  contrastWarnings,
  createDefaultTokens,
  DEFAULT_TOKENS,
  generatePalette,
  tokensSchema,
  WCAG_CRITERIA,
  type ColorsInput,
} from "@/spec";
import * as spec from "@/spec";
import { hexToOklch, oklchToHex, toHex } from "@/spec/color";

// P2.3: the contrast checker, the shade adjuster and the warning API.

// The sweeps over 4,096 palettes take a couple of seconds on a slow CI runner.
vi.setConfig({ testTimeout: 30_000 });

const colorsSchema = tokensSchema.shape.colors;

/**
 * The WCAG 2.2 formula written out again, on its own, as the test's oracle.
 * (The code under test uses `contrastRatio` from `color.ts`; this proves it.)
 */
function oracle(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** A block that passes, on white, with every colour in it easy to change. */
function passing(): ColorsInput {
  return createDefaultTokens().colors;
}

/** Same, with one colour (a dotted path under `colors`) replaced. */
function with_(key: string, hex: string): ColorsInput {
  const colors = passing();
  if (key.startsWith("states.")) {
    colors.states[key.slice(7) as keyof ColorsInput["states"]] = hex;
  } else {
    (colors as unknown as Record<string, string>)[key] = hex;
  }
  return colors;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** The 4,096 colours on a 17-step grid, as the palette tests use. */
const grid: string[] = [];
for (let r = 0; r < 256; r += 17) {
  for (let g = 0; g < 256; g += 17) {
    for (let b = 0; b < 256; b += 17) grid.push(toHex([r, g, b]));
  }
}

/** The grid and its palettes, made once (the sweep tests below share them). */
const sweep = grid.map((primary) => ({
  primary,
  palette: generatePalette(primary),
}));

/** A sweep of hues at four lightness and chroma levels. */
const hueSweep: string[] = [];
for (let hue = 0; hue < 360; hue += 15) {
  for (const [l, c] of [
    [0.2, 0.05],
    [0.5, 0.15],
    [0.8, 0.12],
    [0.95, 0.04],
  ]) {
    hueSweep.push(oklchToHex({ l, c, h: hue }));
  }
}

const PRIMARY_PATH = "design.tokens.colors.primary";

describe("reference numbers (known WCAG pairs, from outside the code)", () => {
  // Published figures: black on white is 21:1 by definition, #767676 is the
  // lightest grey that passes 4.5:1 on white (4.54), #777777 is just under
  // (4.48), #949494 is the lightest grey that passes 3:1 (3.03), #959595 is
  // just under (2.995, which rounds to 3.00 and still fails), yellow on white is 1.07:1, blue on white 8.59:1.
  it.each([
    ["#000000", "#ffffff", 21],
    ["#767676", "#ffffff", 4.54],
    ["#777777", "#ffffff", 4.48],
    ["#949494", "#ffffff", 3.03],
    ["#959595", "#ffffff", 2.995],
    ["#ffff00", "#ffffff", 1.07],
    ["#0000ff", "#ffffff", 8.59],
  ])("%s on %s is %s:1", (a, b, expected) => {
    expect(contrastRatio(a, b)).toBeCloseTo(expected, 2);
    expect(oracle(a, b)).toBeCloseTo(expected, 2);
  });

  it("the checker's requirements are the WCAG 2.2 AA numbers", () => {
    expect(CONTRAST_REQUIREMENTS).toEqual({
      text: 4.5,
      largeText: 3,
      nonText: 3,
    });
    expect(WCAG_CRITERIA).toEqual({
      "1.4.3": "Contrast (Minimum)",
      "1.4.11": "Non-text Contrast",
    });
  });

  it("exposes contrastRatio publicly and keeps the rest of color.ts internal", () => {
    expect(spec.contrastRatio("#000000", "#ffffff")).toBe(21);
    for (const internal of [
      "parseHex",
      "toHex",
      "relativeLuminance",
      "hexToOklch",
      "oklchToHex",
      "oklabDistance",
    ]) {
      expect(spec).not.toHaveProperty(internal);
    }
  });
});

describe("checkContrast: the defaults and the generator", () => {
  it("DEFAULT_TOKENS.colors passes, with all 8 pairs measured", () => {
    const report = checkContrast(DEFAULT_TOKENS.colors);
    expect(report).toEqual({ passes: true, findings: [], checked: 8 });
  });

  it("measures exactly the pairs in CONTRAST_CODES, in that order", () => {
    expect(CONTRAST_CODES).toEqual([
      "text-on-background",
      "secondary-on-background",
      "primary-text-on-background",
      "primary-graphic-on-background",
      "success-on-background",
      "warning-on-background",
      "error-on-background",
      "info-on-background",
    ]);
    expect(CONTRAST_CODES).toHaveLength(checkContrast(passing()).checked);
    // Everything bad at once reports every code, once, in order.
    const allBad: ColorsInput = {
      primary: "#ffffff",
      secondary: "#ffffff",
      background: "#ffffff",
      text: "#ffffff",
      states: {
        success: "#ffffff",
        warning: "#ffffff",
        error: "#ffffff",
        info: "#ffffff",
      },
    };
    expect(checkContrast(allBad).findings.map((f) => f.code)).toEqual(
      CONTRAST_CODES,
    );
  });

  it("every generatePalette output over the 4,096-colour grid passes, except for the primary", () => {
    const flagged: string[] = [];
    for (const { primary, palette } of sweep) {
      const { findings } = checkContrast(palette);
      // Only the primary may be flagged: the generator guarantees the rest.
      expect(
        findings.filter((f) => f.path !== PRIMARY_PATH),
        primary,
      ).toEqual([]);

      // And it is flagged exactly when the primary is under 4.5:1 on the
      // background (4.5 needed for text; 3 for non-text), by the oracle.
      const ratio = oracle(primary, palette.background);
      const codes = findings.map((f) => f.code);
      expect(codes.includes("primary-text-on-background"), primary).toBe(
        ratio < 4.5,
      );
      expect(codes.includes("primary-graphic-on-background"), primary).toBe(
        ratio < 3,
      );
      if (findings.length > 0) flagged.push(primary);
    }
    // Both sides of the rule are really exercised by the grid.
    expect(flagged.length).toBeGreaterThan(500);
    expect(flagged.length).toBeLessThan(grid.length - 500);
  });

  it("the same holds for the hue sweep", () => {
    for (const primary of hueSweep) {
      const { findings } = checkContrast(generatePalette(primary));
      expect(findings.filter((f) => f.path !== PRIMARY_PATH)).toEqual([]);
    }
  });

  it("dark, light, grey and yellow primaries", () => {
    const codesFor = (primary: string) =>
      checkContrast(generatePalette(primary)).findings.map((f) => f.code);

    // Dark colours carry text and a solid button label.
    expect(codesFor("#000000")).toEqual([]);
    expect(codesFor("#000033")).toEqual([]);
    expect(codesFor("#1d4ed8")).toEqual([]);

    // A mid grey is readable as a border (about 3.9:1) but not as a link.
    expect(codesFor("#808080")).toEqual(["primary-text-on-background"]);

    // Light primaries and yellows are flagged for both: close to invisible.
    for (const light of ["#ffffff", "#ffff00", "#ffffcc", "#fffacd"]) {
      expect(codesFor(light), light).toEqual([
        "primary-text-on-background",
        "primary-graphic-on-background",
      ]);
    }
  });
});

describe("checkContrast: the thresholds, exactly at the boundary", () => {
  it("4.5:1 for text: #767676 on white passes, #777777 fails (every text role)", () => {
    for (const key of [
      "text",
      "secondary",
      "primary",
      "states.success",
      "states.warning",
      "states.error",
      "states.info",
    ]) {
      expect(checkContrast(with_(key, "#767676")).passes, key).toBe(true);
      const failing = checkContrast(with_(key, "#777777"));
      expect(failing.passes, key).toBe(false);
      expect(failing.findings.every((f) => f.required === 4.5)).toBe(true);
    }
  });

  it("3:1 for non-text: #949494 passes it, #959595 fails it (the primary)", () => {
    const grey = checkContrast(with_("primary", "#949494")).findings;
    // Passes 3:1 (borders, rings) but not 4.5:1 (links, button labels).
    expect(grey.map((f) => f.code)).toEqual(["primary-text-on-background"]);

    const lighter = checkContrast(with_("primary", "#959595")).findings;
    expect(lighter.map((f) => f.code)).toEqual([
      "primary-text-on-background",
      "primary-graphic-on-background",
    ]);
    const graphic = lighter[1];
    expect(graphic.required).toBe(3);
    expect(graphic.criterion).toBe("1.4.11");
    expect(graphic.ratio).toBeLessThan(3);
    expect(graphic.ratio).toBeGreaterThan(2.9);
  });

  it("a ratio is compared unrounded: just under 4.5 fails even though it would display as 4.50", () => {
    // Walk the greys for the pair straddling 4.5 and confirm the finding keeps
    // the true ratio (4.478...) rather than a rounded one.
    const [finding] = checkContrast(with_("text", "#777777")).findings;
    expect(finding.ratio).toBeCloseTo(oracle("#777777", "#ffffff"), 10);
    expect(finding.ratio).toBeLessThan(4.5);
    const [warning] = contrastWarnings(with_("text", "#777777"));
    expect(warning.message).toContain("4.47:1");
    expect(warning.message).not.toMatch(/has 4\.50:1/);
  });

  it("the background decides: the same colour fails on one page and passes on another", () => {
    const base = with_("text", "#767676");
    expect(checkContrast({ ...base, background: "#ffffff" }).passes).toBe(true);
    // #767676 on #f0f0f0 is under 4.5:1.
    const onGrey = checkContrast({ ...base, background: "#f0f0f0" });
    expect(onGrey.findings.map((f) => f.path)).toContain(
      "design.tokens.colors.text",
    );
  });

  it("works for a dark background too (the checker does not assume a light page)", () => {
    const dark: ColorsInput = {
      primary: "#8ab4f8",
      secondary: "#bdc1c6",
      background: "#202124",
      text: "#ffffff",
      states: {
        success: "#81c995",
        warning: "#fdd663",
        error: "#f28b82",
        info: "#8ab4f8",
      },
    };
    expect(checkContrast(dark).passes).toBe(true);
    expect(checkContrast({ ...dark, text: "#3c4043" }).findings).toHaveLength(
      1,
    );
  });
});

describe("checkContrast: every pair is covered, and what a finding says", () => {
  const cases: [string, string, string[], number[], string[]][] = [
    [
      "text",
      "design.tokens.colors.text",
      ["text-on-background"],
      [4.5],
      ["1.4.3"],
    ],
    [
      "secondary",
      "design.tokens.colors.secondary",
      ["secondary-on-background"],
      [4.5],
      ["1.4.3"],
    ],
    [
      "primary",
      PRIMARY_PATH,
      ["primary-text-on-background", "primary-graphic-on-background"],
      [4.5, 3],
      ["1.4.3", "1.4.11"],
    ],
    [
      "states.success",
      "design.tokens.colors.states.success",
      ["success-on-background"],
      [4.5],
      ["1.4.3"],
    ],
    [
      "states.warning",
      "design.tokens.colors.states.warning",
      ["warning-on-background"],
      [4.5],
      ["1.4.3"],
    ],
    [
      "states.error",
      "design.tokens.colors.states.error",
      ["error-on-background"],
      [4.5],
      ["1.4.3"],
    ],
    [
      "states.info",
      "design.tokens.colors.states.info",
      ["info-on-background"],
      [4.5],
      ["1.4.3"],
    ],
  ];

  it.each(cases)(
    "%s fails alone: only its own findings, with path, ratio, requirement and criterion",
    (key, path, codes, required, criteria) => {
      // The colour is made the same as the page: ratio 1, the worst case.
      const { findings } = checkContrast(with_(key, "#ffffff"));
      expect(findings.map((f) => f.code)).toEqual(codes);
      expect(findings.map((f) => f.path)).toEqual(codes.map(() => path));
      expect(findings.map((f) => f.required)).toEqual(required);
      expect(findings.map((f) => f.criterion)).toEqual(criteria);
      for (const finding of findings) {
        expect(finding.ratio).toBe(1);
        expect(finding.foreground).toBe("#ffffff");
        expect(finding.background).toBe("#ffffff");
        expect(finding.usage.length).toBeGreaterThan(5);
      }
    },
  );

  it("the measured ratio is the oracle's, for the pair named in the finding", () => {
    const colors = with_("secondary", "#aaaaaa");
    const [finding] = checkContrast(colors).findings;
    expect(finding.foreground).toBe("#aaaaaa");
    expect(finding.background).toBe(colors.background);
    expect(finding.ratio).toBeCloseTo(oracle("#aaaaaa", colors.background), 10);
  });

  it("reads colours case-insensitively and reports lower-case", () => {
    const [finding] = checkContrast(with_("text", "#FFFFFF")).findings;
    expect(finding.foreground).toBe("#ffffff");
    expect(checkContrast(with_("text", "#202124".toUpperCase())).passes).toBe(
      true,
    );
  });
});

describe("checkContrast: input handling", () => {
  it("never mutates its input, frozen or not, and returns fresh results", () => {
    const frozen = deepFreeze(with_("primary", "#ffff00"));
    const before = JSON.stringify(frozen);
    const first = checkContrast(frozen);
    const second = checkContrast(frozen);
    expect(JSON.stringify(frozen)).toBe(before);
    expect(first).toEqual(second);
    expect(first.findings).not.toBe(second.findings);
    // The same for the other functions that read a block.
    contrastWarnings(frozen);
    adjustColors(frozen);
    expect(JSON.stringify(frozen)).toBe(before);
  });

  it("is deterministic", () => {
    const colors = generatePalette("#ffee00");
    expect(checkContrast(colors)).toEqual(checkContrast(colors));
  });

  it.each(["", "#fff", "1d4ed8", "#zzzzzz", "blue", " #ffffff"])(
    "throws a RangeError for a colour that is %j, in any slot",
    (bad) => {
      for (const key of [
        "primary",
        "secondary",
        "background",
        "text",
        "states.error",
      ]) {
        expect(() => checkContrast(with_(key, bad))).toThrow(RangeError);
      }
    },
  );
});

describe("adjustShade", () => {
  it("leaves a colour that already passes alone (lower-cased)", () => {
    expect(adjustShade("#202124", "#ffffff", 4.5)).toMatchObject({
      status: "unchanged",
      hex: "#202124",
      required: 4.5,
    });
    expect(adjustShade("#202124".toUpperCase(), "#ffffff", 4.5).hex).toBe(
      "#202124",
    );
    // Exactly at the line: #767676 passes 4.5:1 on white as it is.
    expect(adjustShade("#767676", "#ffffff", 4.5).status).toBe("unchanged");
  });

  it("changes one just under the line, by a very small step", () => {
    const result = adjustShade("#777777", "#ffffff", 4.5);
    expect(result.status).toBe("adjusted");
    // Visually the next grey: #777777 -> about #767676.
    expect(oklabDistanceOf("#777777", result.hex)).toBeLessThan(0.01);
    expect(oracle(result.hex, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  function oklabDistanceOf(a: string, b: string): number {
    const [x, y] = [hexToOklch(a), hexToOklch(b)];
    return Math.hypot(x.l - y.l, x.c - y.c);
  }

  it("the result reaches the ratio (checked with the oracle), for 3, 4.5 and 7, on white, a tint and a dark page", () => {
    const backgrounds = ["#ffffff", "#fafaf5", "#202124"];
    for (const hex of [...hueSweep, ...grid.filter((_, i) => i % 7 === 0)]) {
      for (const against of backgrounds) {
        for (const required of [3, 4.5, 7]) {
          const result = adjustShade(hex, against, required);
          expect(result.status).not.toBe("unreachable");
          expect(
            oracle(result.hex, against),
            `${hex} on ${against}`,
          ).toBeGreaterThanOrEqual(required);
          expect(result.ratio).toBeCloseTo(oracle(result.hex, against), 10);
          expect(result.required).toBe(required);
        }
      }
    }
  });

  it("keeps the hue (within 4 degrees) of a colour with chroma, however far it moves", () => {
    let compared = 0;
    for (const hex of [...hueSweep, ...grid]) {
      const before = hexToOklch(hex);
      if (before.c < 0.05) continue;
      const result = adjustShade(hex, "#ffffff", 7);
      if (result.status !== "adjusted") continue;
      const after = hexToOklch(result.hex);
      if (after.c < 0.03) continue; // near black, hue is rounding noise
      const gap = Math.abs(before.h - after.h);
      expect(Math.min(gap, 360 - gap), `${hex} -> ${result.hex}`).toBeLessThan(
        4,
      );
      compared++;
    }
    expect(compared).toBeGreaterThan(500);
  });

  it("moves only lightness: it never raises the chroma, and the direction is away from the page", () => {
    for (const hex of hueSweep) {
      const before = hexToOklch(hex);
      const result = adjustShade(hex, "#ffffff", 4.5);
      if (result.status !== "adjusted") continue;
      const after = hexToOklch(result.hex);
      expect(after.c).toBeLessThanOrEqual(before.c + 0.005);
      expect(after.l).toBeLessThan(before.l); // darker on a light page
    }
  });

  it("is the smallest step: nothing closer in lightness passes (brute-force search)", () => {
    for (const hex of [...hueSweep.filter((_, i) => i % 3 === 0), "#ffff00"]) {
      for (const required of [3, 4.5]) {
        const result = adjustShade(hex, "#ffffff", required);
        if (result.status !== "adjusted") continue;
        const start = hexToOklch(hex);
        // Search outward from the start in much finer steps than the code's.
        let nearest = Infinity;
        for (let step = 1; step < 2000; step++) {
          const l = start.l - step * 0.0005;
          if (l < 0) break;
          if (
            oracle(oklchToHex({ l, c: start.c, h: start.h }), "#ffffff") >=
            required
          ) {
            nearest = step * 0.0005;
            break;
          }
        }
        const moved = start.l - hexToOklch(result.hex).l;
        // The code's step is 0.0025 and hex rounding adds a hair.
        expect(moved, `${hex} at ${required}`).toBeLessThanOrEqual(
          nearest + 0.0025 + 0.003,
        );
        expect(moved).toBeGreaterThanOrEqual(nearest - 0.003);
      }
    }
  });

  it("is deterministic and pure", () => {
    const results = Array.from({ length: 4 }, () =>
      adjustShade("#ffcc00", "#fffdf5", 4.5),
    );
    for (const result of results) expect(result).toEqual(results[0]);
    expect(Object.isFrozen(results[0])).toBe(false);
  });

  it("goes lighter on a dark page, darker when that is the only way, and darker on a tie", () => {
    // Dark page: the text has to get lighter.
    const lighter = adjustShade("#444444", "#202124", 4.5);
    expect(lighter.status).toBe("adjusted");
    expect(hexToOklch(lighter.hex).l).toBeGreaterThan(hexToOklch("#444444").l);

    // Light page: darker.
    const darker = adjustShade("#bbbbbb", "#ffffff", 4.5);
    expect(hexToOklch(darker.hex).l).toBeLessThan(hexToOklch("#bbbbbb").l);

    // On a mid grey page (#808080) only black reaches 5:1 (white has 3.9:1).
    const mid = adjustShade("#7a7a7a", "#808080", 5);
    expect(mid.status).toBe("adjusted");
    expect(hexToOklch(mid.hex).l).toBeLessThan(hexToOklch("#7a7a7a").l);
    expect(oracle(mid.hex, "#808080")).toBeGreaterThanOrEqual(5);
  });

  it("says so when no shade can reach the ratio, and leaves the colour as given", () => {
    // Over 21:1 is impossible anywhere.
    const impossible = adjustShade("#123456", "#ffffff", 22);
    expect(impossible).toMatchObject({
      status: "unreachable",
      hex: "#123456",
      required: 22,
    });
    expect(impossible.ratio).toBeCloseTo(oracle("#123456", "#ffffff"), 10);

    // 7:1 on a mid grey: black has 5.3:1, white 3.9:1.
    expect(adjustShade("#7a7a7a", "#808080", 7).status).toBe("unreachable");
    expect(adjustShade("#7A7A7A", "#808080", 7).hex).toBe("#7a7a7a");
  });

  it("4.5:1 is reachable on every background (black or white always has at least 4.58:1)", () => {
    for (const background of grid) {
      const result = adjustShade("#7a7a7a", background, 4.5);
      expect(result.status, background).not.toBe("unreachable");
      expect(oracle(result.hex, background)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("works for black, white and greys, and for the extremes of the walk", () => {
    expect(adjustShade("#ffffff", "#ffffff", 4.5).hex).toMatch(
      /^#[0-9a-f]{6}$/,
    );
    expect(oracle(adjustShade("#ffffff", "#ffffff", 21).hex, "#ffffff")).toBe(
      21,
    );
    expect(adjustShade("#000000", "#000000", 21).hex).toBe("#ffffff");
    for (const grey of ["#000000", "#808080", "#ffffff", "#fefefe"]) {
      expect(
        oracle(adjustShade(grey, "#ffffff", 4.5).hex, "#ffffff"),
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("never throws for a valid colour, whatever the ratio asked", () => {
    for (const hex of grid.filter((_, i) => i % 11 === 0)) {
      for (const required of [0, 1, 3, 4.5, 7, 12, 21, 30]) {
        expect(() => adjustShade(hex, "#fffdf5", required)).not.toThrow();
        expect(() => adjustShade("#336699", hex, required)).not.toThrow();
      }
    }
  });

  it("throws a RangeError for input that is not a 6-digit hex, or a ratio that is not a number", () => {
    expect(() => adjustShade("blue", "#ffffff", 4.5)).toThrow(RangeError);
    expect(() => adjustShade("#336699", "#fff", 4.5)).toThrow(RangeError);
    expect(() => adjustShade("#336699", "#ffffff", NaN)).toThrow(RangeError);
    expect(() => adjustShade("#336699", "#ffffff", Infinity)).toThrow(
      RangeError,
    );
    expect(() =>
      adjustShade("#336699", "#ffffff", "4.5" as unknown as number),
    ).toThrow(RangeError);
  });
});

describe("contrastWarnings", () => {
  it("is empty when everything passes", () => {
    expect(contrastWarnings(DEFAULT_TOKENS.colors)).toEqual([]);
    expect(contrastWarnings(generatePalette("#1d4ed8"))).toEqual([]);
  });

  it("has one warning per finding, with the finding's fields plus a message and a suggestion", () => {
    const colors = generatePalette("#ffff00");
    const findings = checkContrast(colors).findings;
    const warnings = contrastWarnings(colors);
    expect(warnings).toHaveLength(2);
    expect(warnings).toMatchObject(findings);
    for (const warning of warnings) {
      expect(typeof warning.message).toBe("string");
      expect(warning.suggestion.hex).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("a pale yellow primary: both warnings share one suggestion that fixes both", () => {
    const colors = generatePalette("#ffffcc");
    const [text, graphic] = contrastWarnings(colors);
    expect(text.code).toBe("primary-text-on-background");
    expect(graphic.code).toBe("primary-graphic-on-background");
    expect(text.suggestion).toEqual(graphic.suggestion);

    const applied = { ...colors, primary: text.suggestion.hex };
    expect(checkContrast(applied).passes).toBe(true);
    expect(
      oracle(text.suggestion.hex, colors.background),
    ).toBeGreaterThanOrEqual(4.5);
    // The suggestion keeps the yellow-ish hue instead of jumping to grey.
    expect(hexToOklch(text.suggestion.hex).h).toBeGreaterThan(80);
    expect(hexToOklch(text.suggestion.hex).h).toBeLessThan(120);
  });

  it("a primary that fails only the text rule is suggested at 4.5:1, not more", () => {
    const colors = generatePalette("#808080");
    const [warning] = contrastWarnings(colors);
    expect(warning.code).toBe("primary-text-on-background");
    expect(warning.suggestion.ratio).toBeGreaterThanOrEqual(4.5);
    expect(warning.suggestion.ratio).toBeLessThan(4.6);
  });

  it("the message is plain English with the colour, the shown ratio, the need, the criterion and the fix", () => {
    const [warning] = contrastWarnings(with_("states.error", "#ff8080"));
    const ratio = oracle("#ff8080", "#ffffff");
    const floored = (Math.floor(ratio * 100) / 100).toFixed(2);
    expect(warning.message).toContain("Error colour #ff8080");
    expect(warning.message).toContain(`${floored}:1`);
    expect(warning.message).toContain("at least 4.5:1");
    expect(warning.message).toContain("WCAG 1.4.3 Contrast (Minimum)");
    expect(warning.message).toContain(warning.suggestion.hex);
    expect(warning.message).toContain("error messages");
  });

  it("the suggestion for every kind of colour fixes it", () => {
    for (const key of [
      "text",
      "secondary",
      "primary",
      "states.success",
      "states.warning",
      "states.error",
      "states.info",
    ]) {
      const colors = with_(key, "#ffffcc");
      const warnings = contrastWarnings(colors);
      expect(warnings.length).toBeGreaterThan(0);
      for (const warning of warnings) {
        expect(warning.path.endsWith(key)).toBe(true);
        expect(
          oracle(warning.suggestion.hex, colors.background),
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("adjustColors", () => {
  it("returns an equal, separate copy when everything passes", () => {
    const result = adjustColors(DEFAULT_TOKENS.colors);
    expect(result.adjustments).toEqual([]);
    expect(result.colors).toEqual(DEFAULT_TOKENS.colors);
    expect(result.colors).not.toBe(DEFAULT_TOKENS.colors);
    expect(result.colors.states).not.toBe(DEFAULT_TOKENS.colors.states);
  });

  it("fixes a failing primary, touches nothing else, and reports what it did", () => {
    const colors = generatePalette("#ffff00");
    const result = adjustColors(colors);
    expect(result.adjustments).toHaveLength(1); // two findings, one path, one change
    const [change] = result.adjustments;
    expect(change).toMatchObject({ path: PRIMARY_PATH, from: "#ffff00" });
    expect(result.colors.primary).toBe(change.to);
    expect(result.colors).toEqual({ ...colors, primary: change.to });
    expect(checkContrast(result.colors).passes).toBe(true);
    expect(colorsSchema.safeParse(result.colors).success).toBe(true);
  });

  it("fixes several at once, including a state colour, and never changes the background", () => {
    const colors = {
      ...passing(),
      text: "#999999",
      states: { ...passing().states, warning: "#ffcc00" },
    };
    const result = adjustColors(colors);
    expect(result.adjustments.map((a) => a.path).sort()).toEqual([
      "design.tokens.colors.states.warning",
      "design.tokens.colors.text",
    ]);
    expect(result.colors.background).toBe(colors.background);
    expect(checkContrast(result.colors).passes).toBe(true);
    expect(result.colors.secondary).toBe(colors.secondary);
  });

  it("makes every generated palette over the grid pass the checker, and changes only the primary", () => {
    for (const { primary, palette } of sweep) {
      const { colors, adjustments } = adjustColors(palette);
      expect(checkContrast(colors).passes, primary).toBe(true);
      expect(adjustments.every((a) => a.path === PRIMARY_PATH)).toBe(true);
      expect(colors).toEqual({ ...palette, primary: colors.primary });
      expect(colorsSchema.safeParse(colors).success).toBe(true);
    }
  });

  it("is idempotent: adjusting an adjusted block changes nothing", () => {
    for (const primary of ["#ffff00", "#ffffcc", "#808080", "#00ff00"]) {
      const once = adjustColors(generatePalette(primary)).colors;
      const twice = adjustColors(once);
      expect(twice.adjustments).toEqual([]);
      expect(twice.colors).toEqual(once);
    }
  });
});
