import {
  contrastRatio,
  hexToOklch,
  oklchToHex,
  parseHex,
  toHex,
} from "./color";
import type { DesignTokens } from "./tokens";

/**
 * Palette generator (brief section 6, "Colours", P2.2): one primary colour in,
 * the whole `design.tokens.colors` block out.
 *
 * Pure and deterministic: the same primary always gives the same palette (no
 * randomness, no clock, no input but the primary), and every valid hex colour
 * gives a valid palette. Anything that is not a 6-digit hex colour throws a
 * `RangeError`; validate with `hexColorSchema` or `tokensSchema` at the
 * boundary first, as the rest of the spec does.
 *
 * ## The colour maths
 *
 * Colours are made in **OKLCH** (`color.ts`): lightness, chroma, hue. The
 * generator keeps the primary's hue for the neutral colours and searches over
 * lightness only, because in OKLCH changing lightness does not change the hue.
 *
 * - **primary** is the brand colour, returned as chosen (lower-cased, so
 *   `#1D4ED8` and `#1d4ed8` give one palette). It is never adjusted here: it
 *   is the person's choice, and whether it can carry text or a button is the
 *   contrast checker's question (P2.3).
 * - **background** is a near-white tint of the primary: lightness 0.99, and a
 *   chroma of 8% of the primary's, at most 0.01 (so it is only just not
 *   neutral). A grey primary gives a plain light grey-white, a saturated one a
 *   faint wash of its hue. The page is always light; there is no dark theme.
 * - **text** is the primary's hue at very low chroma (10% of the primary's, at
 *   most 0.02), made as light as it can be while keeping at least
 *   `PALETTE_CONTRAST.text` (14:1) on the background. Near-black, and well
 *   over the AA 4.5:1 and the AAA 7:1.
 * - **secondary** is the quiet companion for muted text and accents: the
 *   primary's hue at 30% of its chroma (at most 0.04), as light as it can be
 *   while keeping at least `PALETTE_CONTRAST.secondary` (6:1) on the
 *   background. It is a muted, readable version of the brand hue, not a
 *   second brand colour; for a muted primary at about that lightness it can be
 *   close to the primary.
 * - **states** have fixed hues so they keep their meaning whatever the brand
 *   is (success green, warning amber, error red, info blue) and a fixed target
 *   chroma. Each is made as light as it can be while keeping at least
 *   `PALETTE_CONTRAST.state` (4.8:1) on the background, so it is readable as
 *   text (an error message) and as a fill with the background as its text.
 *   The primary is not avoided: a blue primary and the info blue can end up
 *   close, because the person chose a colour that means "info" to everyone.
 *
 * ## How a colour is tuned to the background
 *
 * `tune` walks lightness from 0.9 down in steps of 0.005. At each step it
 * makes the colour (the chroma is lowered when the hue and lightness do not
 * exist in sRGB, so hue and lightness are never changed to fit), rounds it to
 * the hex that will be stored, and measures the WCAG 2.2 contrast ratio of
 * **that hex** against the background hex. The first one that reaches the
 * target wins, which is the lightest, most vivid one that passes. Measuring
 * the stored hex means rounding can never lower the result below the target.
 * At lightness 0 the colour is black, which passes any target here, so the
 * walk always ends.
 *
 * The targets are above the AA minimum of 4.5:1 so that a checker that rounds
 * differently still agrees. They are guarantees of the generator, pinned by
 * tests over 4,096 primaries; the enforced AA check, the auto-adjust of a
 * shade and the warning API are P2.3.
 */

/** Contrast the generator guarantees on the background, as WCAG 2.2 ratios. */
export const PALETTE_CONTRAST = {
  /** Body text. Above AAA (7:1). */
  text: 14,
  /** Secondary text. Above AA (4.5:1) with room. */
  secondary: 6,
  /** Each state colour used as text. A little above AA (4.5:1). */
  state: 4.8,
} as const;

/** The hue (degrees, OKLCH) and target chroma of each state colour. Fixed on purpose. */
const STATE_COLOURS = {
  success: { h: 145, c: 0.16 },
  warning: { h: 75, c: 0.14 },
  error: { h: 27, c: 0.2 },
  info: { h: 250, c: 0.16 },
} as const;

/** Lightness at which the walk starts, its step, and how many steps reach 0. */
const START_LIGHTNESS = 0.9;
const LIGHTNESS_STEP = 0.005;
const WALK_STEPS = Math.round(START_LIGHTNESS / LIGHTNESS_STEP);

/**
 * The lightest colour of the given hue and chroma that has at least `target`
 * contrast on `background`. See "How a colour is tuned to the background".
 */
function tune(
  hue: number,
  chroma: number,
  background: string,
  target: number,
): string {
  for (let step = 0; step <= WALK_STEPS; step++) {
    const lightness = START_LIGHTNESS - step * LIGHTNESS_STEP;
    const candidate = oklchToHex({
      l: Math.max(0, lightness),
      c: chroma,
      h: hue,
    });
    if (contrastRatio(candidate, background) >= target) return candidate;
  }
  // Unreachable for a light background (black has well over 14:1 on it), but
  // a function that never throws on a valid colour should not rely on that.
  return toHex([0, 0, 0]);
}

/** Where the dark background sits: very dark, with a trace of the brand hue. */
const DARK_BACKGROUND_LIGHTNESS = 0.17;
/** Where the walk up from the background starts, for colours that need only AA. */
const DARK_WALK_START = 0.3;

/**
 * The mirror of `tune` for a dark background: the darkest colour of the given
 * hue and chroma that has at least `target` contrast on `background`, found
 * by walking lightness up from `DARK_WALK_START`. White passes any target
 * here, so the walk always ends.
 */
function tuneOnDark(
  hue: number,
  chroma: number,
  background: string,
  target: number,
): string {
  const steps = Math.round((1 - DARK_WALK_START) / LIGHTNESS_STEP);
  for (let step = 0; step <= steps; step++) {
    const candidate = oklchToHex({
      l: Math.min(1, DARK_WALK_START + step * LIGHTNESS_STEP),
      c: chroma,
      h: hue,
    });
    if (contrastRatio(candidate, background) >= target) return candidate;
  }
  return toHex([255, 255, 255]);
}

/**
 * The dark palette for one primary colour (P3.13): the same idea as
 * `generatePalette`, turned over. The background is very dark with a trace of
 * the brand hue, the text is nearly white (above `PALETTE_CONTRAST.text`), and
 * the secondary and the four states are the darkest shades that still reach
 * their targets. The primary is returned as chosen, like in `generatePalette`;
 * `adjustColors` moves it when it cannot be read on the dark background.
 * Pure and deterministic; throws a `RangeError` for anything but a 6-digit hex.
 */
export function generateDarkPalette(primary: string): Palette {
  parseHex(primary);
  const brand = hexToOklch(primary);
  const background = oklchToHex({
    l: DARK_BACKGROUND_LIGHTNESS,
    c: Math.min(0.02, brand.c * 0.15),
    h: brand.h,
  });
  return {
    primary: primary.toLowerCase(),
    secondary: tuneOnDark(
      brand.h,
      Math.min(0.04, brand.c * 0.3),
      background,
      PALETTE_CONTRAST.secondary,
    ),
    background,
    text: tuneOnDark(
      brand.h,
      Math.min(0.015, brand.c * 0.08),
      background,
      Math.max(PALETTE_CONTRAST.text, 14),
    ),
    states: {
      success: tuneOnDark(
        STATE_COLOURS.success.h,
        STATE_COLOURS.success.c,
        background,
        PALETTE_CONTRAST.state,
      ),
      warning: tuneOnDark(
        STATE_COLOURS.warning.h,
        STATE_COLOURS.warning.c,
        background,
        PALETTE_CONTRAST.state,
      ),
      error: tuneOnDark(
        STATE_COLOURS.error.h,
        STATE_COLOURS.error.c,
        background,
        PALETTE_CONTRAST.state,
      ),
      info: tuneOnDark(
        STATE_COLOURS.info.h,
        STATE_COLOURS.info.c,
        background,
        PALETTE_CONTRAST.state,
      ),
    },
  };
}

/** `DesignTokens["colors"]`: what `generatePalette` returns. */
export type Palette = DesignTokens["colors"];

/**
 * The full palette for one primary colour (6-digit hex, either case).
 * Returns a fresh object each call, with lower-case hex values. Throws a
 * `RangeError` if `primary` is not a 6-digit hex colour.
 */
export function generatePalette(primary: string): Palette {
  parseHex(primary); // throws RangeError for anything that is not #rrggbb
  const brand = hexToOklch(primary);

  const background = oklchToHex({
    l: 0.99,
    c: Math.min(0.01, brand.c * 0.08),
    h: brand.h,
  });

  return {
    primary: primary.toLowerCase(),
    secondary: tune(
      brand.h,
      Math.min(0.04, brand.c * 0.3),
      background,
      PALETTE_CONTRAST.secondary,
    ),
    background,
    text: tune(
      brand.h,
      Math.min(0.02, brand.c * 0.1),
      background,
      PALETTE_CONTRAST.text,
    ),
    states: {
      success: tune(
        STATE_COLOURS.success.h,
        STATE_COLOURS.success.c,
        background,
        PALETTE_CONTRAST.state,
      ),
      warning: tune(
        STATE_COLOURS.warning.h,
        STATE_COLOURS.warning.c,
        background,
        PALETTE_CONTRAST.state,
      ),
      error: tune(
        STATE_COLOURS.error.h,
        STATE_COLOURS.error.c,
        background,
        PALETTE_CONTRAST.state,
      ),
      info: tune(
        STATE_COLOURS.info.h,
        STATE_COLOURS.info.c,
        background,
        PALETTE_CONTRAST.state,
      ),
    },
  };
}
