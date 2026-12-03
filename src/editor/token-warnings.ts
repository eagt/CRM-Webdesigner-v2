import {
  contrastWarnings,
  type ContrastWarning,
  type DesignTokens,
} from "@/spec";
import { typeScaleSteps } from "@/renderer/type-scale";
import type { PaletteTheme, TokenColorKey } from "./token-transforms";

/**
 * What the token panel warns about (P4.5). A list to show, never a gate: the
 * publish gate is P11.1. Pure, never changes its input.
 */

/** The path the contrast checker reports a colour under. */
export function colorPath(key: TokenColorKey): string {
  const group = ["success", "warning", "error", "info"].includes(key)
    ? "states."
    : "";
  return `design.tokens.colors.${group}${key}`;
}

/** The contrast warnings to show beside one colour (the background has none: it is the reference). One per failing pair of the strictest requirement. */
export function warningsFor(
  warnings: readonly ContrastWarning[],
  key: TokenColorKey,
): ContrastWarning[] {
  const path = colorPath(key);
  const own = warnings.filter((warning) => warning.path === path);
  // A colour can fail two pairs (text 4.5:1 and borders 3:1) and both share one
  // suggested shade: say the strictest once, the fix covers the rest.
  const strictest = Math.max(0, ...own.map((warning) => warning.required));
  return own.filter((warning) => warning.required === strictest);
}

/**
 * Every contrast warning of a token set, with its suggested shade: of the main
 * palette, or with `dark` of the dark one (none when the site has none). The
 * paths are the same in both (`design.tokens.colors.…`), so `warningsFor`
 * works for either.
 */
export function colourWarnings(
  tokens: DesignTokens,
  theme: PaletteTheme = "light",
): ContrastWarning[] {
  if (theme === "dark") {
    return tokens.darkColors ? contrastWarnings(tokens.darkColors) : [];
  }
  return contrastWarnings(tokens.colors);
}

/**
 * The largest heading, in px, above which a fixed size (`fluid: false`) is
 * flagged. A 320px phone fits about 12 characters of a 64px heading per line;
 * above it a normal heading breaks into many lines (P2.10 saw 100px at 320px:
 * five lines and a lone hyphen).
 */
export const LARGE_FIXED_HEADING_PX = 64;

export interface LargeFixedHeading {
  /** The page heading's (`4xl`) size, in px, on every screen. */
  readonly px: number;
}

/** A large type scale that does not grow with the screen, or `null`. */
export function largeFixedHeading(
  typeScale: DesignTokens["typeScale"],
): LargeFixedHeading | null {
  if (typeScale.fluid) return null;
  const top = typeScaleSteps(typeScale).find((step) => step.name === "4xl");
  if (!top || top.maxPx <= LARGE_FIXED_HEADING_PX) return null;
  return { px: top.maxPx };
}
