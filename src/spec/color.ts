/**
 * Colour maths for the palette generator (P2.2). Pure functions over 6-digit
 * hex strings; no dependency, no React, no network.
 *
 * Internal, like `primitives.ts`: it is not exported from `@/spec`, except
 * `contrastRatio`, which `contrast.ts` (P2.3, the contrast checker) re-exports.
 * The checker, the shade adjuster and the warnings are built on it instead of
 * a second copy of the formula.
 *
 * Two colour models are used:
 * - **sRGB** is what a hex string means and what WCAG measures contrast in.
 *   `relativeLuminance` and `contrastRatio` follow WCAG 2.2 (success
 *   criterion 1.4.3, definition of "relative luminance") exactly.
 * - **OKLCH** (lightness, chroma, hue; Björn Ottosson's OKLab, 2020) is where
 *   colours are made. Unlike HSL, equal steps in its lightness look like equal
 *   steps, and changing lightness does not shift the hue, so "the same colour,
 *   but darker until it is readable" is a single number to search over.
 */

/** Red, green and blue as whole numbers from 0 to 255. */
export type Rgb = readonly [red: number, green: number, blue: number];

/** OKLCH: `l` 0 to 1, `c` 0 to about 0.37, `h` in degrees, 0 up to 360. */
export interface Oklch {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** `#rrggbb` (either case) to whole-number channels. Throws on anything else. */
export function parseHex(hex: string): Rgb {
  if (typeof hex !== "string" || !HEX.test(hex)) {
    throw new RangeError(
      `Not a 6-digit hex colour such as #1a73e8: ${String(hex)}`,
    );
  }
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

/** Whole-number channels to lower-case `#rrggbb`. Values are rounded and kept in 0 to 255. */
export function toHex(rgb: Rgb): string {
  return (
    "#" +
    rgb
      .map((channel) => Math.min(255, Math.max(0, Math.round(channel))))
      .map((channel) => channel.toString(16).padStart(2, "0"))
      .join("")
  );
}

// ---------------------------------------------------------------------------
// sRGB <-> linear light
// ---------------------------------------------------------------------------

/** One sRGB channel (0 to 1) to linear light (the sRGB transfer function). */
function toLinear(channel: number): number {
  return channel <= 0.04045
    ? channel / 12.92
    : Math.pow((channel + 0.055) / 1.055, 2.4);
}

/** Linear light to one sRGB channel (0 to 1). */
function fromLinear(linear: number): number {
  return linear <= 0.0031308
    ? linear * 12.92
    : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055;
}

function linearChannels(hex: string): [number, number, number] {
  const [r, g, b] = parseHex(hex);
  return [toLinear(r / 255), toLinear(g / 255), toLinear(b / 255)];
}

// ---------------------------------------------------------------------------
// WCAG contrast
// ---------------------------------------------------------------------------

/** WCAG 2.2 relative luminance: 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = linearChannels(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.2 contrast ratio between two colours: 1 (same) to 21 (black on white). Order does not matter. */
export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

// ---------------------------------------------------------------------------
// OKLab / OKLCH
// ---------------------------------------------------------------------------

/** A hex colour to OKLCH. A grey has chroma 0 and, as it has no hue, hue 0. */
export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = linearChannels(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bAxis = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const chroma = Math.hypot(a, bAxis);
  // A grey's a and b are rounding noise; its hue would be random, so it is 0.
  const hue =
    chroma < 1e-4 ? 0 : normaliseHue((Math.atan2(bAxis, a) * 180) / Math.PI);
  return { l: lightness, c: chroma < 1e-4 ? 0 : chroma, h: hue };
}

/** Linear sRGB of an OKLCH colour. Channels may fall outside 0 to 1 (outside the sRGB gamut). */
function oklchToLinear({ l, c, h }: Oklch): [number, number, number] {
  const radians = (h * Math.PI) / 180;
  const a = c * Math.cos(radians);
  const b = c * Math.sin(radians);

  const lCube = Math.pow(l + 0.3963377774 * a + 0.2158037573 * b, 3);
  const mCube = Math.pow(l - 0.1055613458 * a - 0.0638541728 * b, 3);
  const sCube = Math.pow(l - 0.0894841775 * a - 1.291485548 * b, 3);

  return [
    4.0767416621 * lCube - 3.3077115913 * mCube + 0.2309699292 * sCube,
    -1.2684380046 * lCube + 2.6097574011 * mCube - 0.3413193965 * sCube,
    -0.0041960863 * lCube - 0.7034186147 * mCube + 1.707614701 * sCube,
  ];
}

/** How far a channel may leave 0 to 1 and still count as inside the gamut (float noise). */
const GAMUT_EPSILON = 1e-6;

function inGamut(channels: readonly number[]): boolean {
  return channels.every(
    (channel) => channel >= -GAMUT_EPSILON && channel <= 1 + GAMUT_EPSILON,
  );
}

/**
 * An OKLCH colour as hex. **Gamut mapping:** when the colour is outside sRGB,
 * lightness and hue are kept and the chroma is lowered (by bisection, to the
 * highest chroma that fits). So the result is the most vivid colour that
 * exists at that lightness and hue, never a different hue or a different
 * lightness (which is what clipping each channel would give).
 */
export function oklchToHex({ l, c, h }: Oklch): string {
  const lightness = Math.min(1, Math.max(0, l));
  const hue = normaliseHue(h);
  let chroma = Math.max(0, c);

  if (!inGamut(oklchToLinear({ l: lightness, c: chroma, h: hue }))) {
    let low = 0; // always inside the gamut
    let high = chroma; // known to be outside
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2;
      if (inGamut(oklchToLinear({ l: lightness, c: middle, h: hue })))
        low = middle;
      else high = middle;
    }
    chroma = low;
  }

  const [r, g, b] = oklchToLinear({ l: lightness, c: chroma, h: hue });
  return toHex([
    fromLinear(Math.min(1, Math.max(0, r))) * 255,
    fromLinear(Math.min(1, Math.max(0, g))) * 255,
    fromLinear(Math.min(1, Math.max(0, b))) * 255,
  ]);
}

/**
 * Distance between two colours in OKLab (straight line; about 0.02 is the
 * smallest difference most people notice, 0.1 or more is plainly a different
 * colour).
 */
export function oklabDistance(a: string, b: string): number {
  const first = hexToOklch(a);
  const second = hexToOklch(b);
  const firstA = first.c * Math.cos((first.h * Math.PI) / 180);
  const firstB = first.c * Math.sin((first.h * Math.PI) / 180);
  const secondA = second.c * Math.cos((second.h * Math.PI) / 180);
  const secondB = second.c * Math.sin((second.h * Math.PI) / 180);
  return Math.hypot(first.l - second.l, firstA - secondA, firstB - secondB);
}

/** A hue in degrees brought into 0 up to (not including) 360. */
function normaliseHue(hue: number): number {
  return ((hue % 360) + 360) % 360;
}
