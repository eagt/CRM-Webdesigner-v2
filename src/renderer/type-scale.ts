import { BREAKPOINTS, MIN_VIEWPORT, type DesignTokens } from "@/spec";

/**
 * The type scale as sizes (P2.4). Pure maths over `design.tokens.typeScale`.
 *
 * The spec stores only `baseSize`, `ratio` and `fluid`; the step names and the
 * fluid viewport range are fixed here, the same for every site.
 *
 * - **Steps:** `sm` (one step below the body), `base` (the body), then six
 *   steps up. Each is the one before times `ratio`, in px, rounded to two
 *   decimals. `4xl` is the page heading.
 * - **The body is never fluid and never under 16px.** `base` is exactly
 *   `baseSize` (16 to 24 by the schema) at every viewport, so the reading size
 *   is the one the owner chose. Fluid type only moves the steps above it.
 * - **`sm` is for captions and labels** and is floored at 14px: a high ratio
 *   would otherwise take it to 10px.
 * - **Fluid:** a step above the body grows linearly from `FLUID_MIN_SHARE` of
 *   its distance above the body at `MIN_VIEWPORT` (320px) to its full size at
 *   `FLUID_MAX_VIEWPORT` (the 1280px breakpoint), and stays at those sizes
 *   outside the range. `fluid: false` uses the full size everywhere.
 * - **Sizes are written in `rem`** (1rem = 16px, the browser default), so a
 *   visitor's own font size setting still scales the text (WCAG 1.4.4). The
 *   `vw` part of a fluid value is always combined with a `rem` part, which keeps
 *   zoom working.
 */

/** Smallest size of the step below the body, in px. */
export const SMALL_STEP_MIN_PX = 14;

/** The fluid range ends at the `xl` breakpoint, in px. */
export const FLUID_MAX_VIEWPORT = BREAKPOINTS.xl;
/** The fluid range starts at the smallest screen designed for, in px. */
export const FLUID_MIN_VIEWPORT = MIN_VIEWPORT;

/**
 * How much of its distance above the body a fluid step keeps at the smallest
 * screen: half of it. With base 16 and ratio 1.25, `4xl` is 48.83px on a
 * desktop and 32.41px on a 320px phone.
 */
export const FLUID_MIN_SHARE = 0.5;

/** The steps in order, with the power of the ratio each one is. */
export const TYPE_STEPS = [
  { name: "sm", exponent: -1 },
  { name: "base", exponent: 0 },
  { name: "lg", exponent: 1 },
  { name: "xl", exponent: 2 },
  { name: "2xl", exponent: 3 },
  { name: "3xl", exponent: 4 },
  { name: "4xl", exponent: 5 },
] as const;

export type TypeStepName = (typeof TYPE_STEPS)[number]["name"];

export type TypeStep = {
  name: TypeStepName;
  /** Size at and below `FLUID_MIN_VIEWPORT`, in px. */
  minPx: number;
  /** Size at and above `FLUID_MAX_VIEWPORT`, in px. Equal to `minPx` for a fixed step. */
  maxPx: number;
  /** `true` when the size changes with the viewport. */
  fluid: boolean;
};

const round = (value: number, decimals: number): number => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

/** A number for CSS: at most `decimals` decimals, no trailing zeros, never `-0`. */
function num(value: number, decimals = 4): string {
  const rounded = round(value, decimals);
  return String(rounded === 0 ? 0 : rounded);
}

/** px to a `rem` length. 1rem is 16px. */
export const remFromPx = (px: number): string =>
  px === 0 ? "0" : `${num(px / 16)}rem`;

/** The sizes of every step for a type scale. */
export function typeScaleSteps(
  typeScale: DesignTokens["typeScale"],
): TypeStep[] {
  const { baseSize, ratio, fluid } = typeScale;
  return TYPE_STEPS.map(({ name, exponent }) => {
    let maxPx = round(baseSize * ratio ** exponent, 2);
    if (exponent < 0) maxPx = Math.max(SMALL_STEP_MIN_PX, maxPx);
    if (exponent <= 0 || !fluid) {
      return { name, minPx: maxPx, maxPx, fluid: false };
    }
    const minPx = round(baseSize + (maxPx - baseSize) * FLUID_MIN_SHARE, 2);
    return { name, minPx, maxPx, fluid: minPx !== maxPx };
  });
}

/**
 * The CSS value of one step: a plain `rem` length, or `clamp(min, rem + vw, max)`
 * for a fluid step. The preferred value is the straight line through
 * (`FLUID_MIN_VIEWPORT`, `minPx`) and (`FLUID_MAX_VIEWPORT`, `maxPx`), so it
 * equals the bounds at the ends of the range and `clamp` holds it there outside.
 */
export function typeStepValue(step: TypeStep): string {
  if (!step.fluid) return remFromPx(step.maxPx);
  const slope =
    (step.maxPx - step.minPx) / (FLUID_MAX_VIEWPORT - FLUID_MIN_VIEWPORT);
  const interceptPx = step.minPx - slope * FLUID_MIN_VIEWPORT;
  // The intercept is base + (max - base) / 3 above the body size, so always positive.
  const vw = num(slope * 100);
  const preferred = `${remFromPx(interceptPx)} + ${vw}vw`;
  return `clamp(${remFromPx(step.minPx)}, ${preferred}, ${remFromPx(step.maxPx)})`;
}
