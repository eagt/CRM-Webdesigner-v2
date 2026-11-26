import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  hexToOklch,
  oklabDistance,
  oklchToHex,
  parseHex,
  relativeLuminance,
  toHex,
} from "@/spec/color";

// P2.2: the colour maths behind the palette generator. Internal module
// (`src/spec/color.ts`), so it is imported by path, not from `@/spec`.

describe("parseHex and toHex", () => {
  it("reads either case and writes lower case", () => {
    expect(parseHex("#1A73E8")).toEqual([26, 115, 232]);
    expect(parseHex("#1a73e8")).toEqual([26, 115, 232]);
    expect(toHex([26, 115, 232])).toBe("#1a73e8");
  });

  it("pads small values and keeps channels in 0 to 255", () => {
    expect(toHex([0, 5, 255])).toBe("#0005ff");
    expect(toHex([-20, 300, 127.6])).toBe("#00ff80");
  });

  it.each([
    "",
    "#fff",
    "1a73e8",
    "#1a73e",
    "#1a73e8f",
    "#gggggg",
    "red",
    " #1a73e8",
  ])("refuses %j with a RangeError", (bad) => {
    expect(() => parseHex(bad)).toThrow(RangeError);
  });

  it("refuses a value that is not a string", () => {
    expect(() => parseHex(undefined as unknown as string)).toThrow(RangeError);
  });
});

describe("WCAG contrast", () => {
  it("black on white is 21:1 and the order does not matter", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 10);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 10);
  });

  it("the same colour is 1:1", () => {
    expect(contrastRatio("#1d4ed8", "#1D4ED8")).toBe(1);
  });

  it("relative luminance runs from 0 (black) to 1 (white)", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 10);
  });

  // Well-known reference points, so the formula is checked against numbers
  // that do not come from this code.
  it("#767676 on white is the darkest grey that passes AA (4.54:1) and #777777 does not", () => {
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it("agrees with the by-hand numbers recorded for DEFAULT_TOKENS in P2.1", () => {
    const onWhite = (hex: string) => contrastRatio(hex, "#ffffff");
    expect(onWhite("#202124")).toBeCloseTo(16.1, 1);
    expect(onWhite("#1d4ed8")).toBeCloseTo(6.7, 1);
    expect(onWhite("#5f6368")).toBeCloseTo(6.05, 2);
    expect(onWhite("#b06000")).toBeCloseTo(4.65, 2);
  });
});

describe("OKLCH", () => {
  it("white is lightness 1 and black lightness 0, both with no chroma", () => {
    expect(hexToOklch("#ffffff")).toMatchObject({ c: 0, h: 0 });
    expect(hexToOklch("#ffffff").l).toBeCloseTo(1, 4);
    expect(hexToOklch("#000000")).toEqual({ l: 0, c: 0, h: 0 });
  });

  it("matches the reference values for sRGB red and blue", () => {
    const red = hexToOklch("#ff0000");
    expect(red.l).toBeCloseTo(0.628, 3);
    expect(red.c).toBeCloseTo(0.2577, 3);
    expect(red.h).toBeCloseTo(29.23, 1);
    const blue = hexToOklch("#0000ff");
    expect(blue.l).toBeCloseTo(0.452, 3);
    expect(blue.h).toBeCloseTo(264.05, 1);
  });

  it("a grey has chroma 0 whatever its lightness", () => {
    for (const grey of ["#111111", "#808080", "#eeeeee"]) {
      expect(hexToOklch(grey).c).toBe(0);
    }
  });

  it("round-trips every hex colour on a 17-step grid (4,096 colours) back to itself", () => {
    for (let r = 0; r < 256; r += 17) {
      for (let g = 0; g < 256; g += 17) {
        for (let b = 0; b < 256; b += 17) {
          const hex = toHex([r, g, b]);
          expect(oklchToHex(hexToOklch(hex))).toBe(hex);
        }
      }
    }
  });

  it("brings an impossible colour into the gamut by lowering chroma only", () => {
    // Chroma 0.4 does not exist at this lightness and hue in sRGB.
    const hex = oklchToHex({ l: 0.6, c: 0.4, h: 145 });
    const back = hexToOklch(hex);
    expect(back.c).toBeGreaterThan(0.1);
    expect(back.c).toBeLessThan(0.4);
    expect(back.l).toBeCloseTo(0.6, 1);
    expect(back.h).toBeCloseTo(145, 0);
  });

  it("keeps the colour when it is already inside the gamut", () => {
    const original = hexToOklch("#3b82f6");
    expect(oklchToHex(original)).toBe("#3b82f6");
  });

  it("handles lightness, chroma and hue outside their ranges without throwing", () => {
    expect(oklchToHex({ l: -1, c: 0.2, h: 10 })).toBe("#000000");
    expect(oklchToHex({ l: 2, c: 0.2, h: 10 })).toBe("#ffffff");
    expect(oklchToHex({ l: 0.5, c: -1, h: 10 })).toBe(
      oklchToHex({ l: 0.5, c: 0, h: 10 }),
    );
    expect(oklchToHex({ l: 0.6, c: 0.1, h: 370 })).toBe(
      oklchToHex({ l: 0.6, c: 0.1, h: 10 }),
    );
    expect(oklchToHex({ l: 0.6, c: 0.1, h: -350 })).toBe(
      oklchToHex({ l: 0.6, c: 0.1, h: 10 }),
    );
  });
});

describe("oklabDistance", () => {
  it("is 0 for the same colour, symmetric, and large between black and white", () => {
    expect(oklabDistance("#1d4ed8", "#1D4ED8")).toBe(0);
    expect(oklabDistance("#1d4ed8", "#d93025")).toBeCloseTo(
      oklabDistance("#d93025", "#1d4ed8"),
      12,
    );
    expect(oklabDistance("#000000", "#ffffff")).toBeCloseTo(1, 3);
  });
});
