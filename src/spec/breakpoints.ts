/**
 * Breakpoints (brief section 6, P2.4).
 *
 * Mobile-first: the base layer has no query and is fluid from about 320px up to
 * 639px. Each breakpoint is a `min-width` query that adds to the layer below it.
 * One fixed set for every site, so it is code and not part of the spec.
 *
 * It lives in `src/spec`, next to the spacing scale, because both the renderer
 * (fluid type) and the section components (responsive image sizes, container
 * logic) need the same numbers and `sections` may not import `renderer`.
 *
 * CSS cannot use a custom property inside `@media (...)`, so a stylesheet writes
 * the number itself. Write exactly one of these values; the no-hard-coded-values
 * check (P2.6) knows them.
 */

/** The five breakpoints of the brief, in px. */
export const BREAKPOINTS = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  "2xl": 1536,
} as const;

/**
 * The optional extra breakpoint (brief section 6), for cases such as a gallery
 * going from one column to two before 640px. Use it only where the base layer
 * is not enough.
 */
export const OPTIONAL_BREAKPOINTS = { xs: 480 } as const;

export type BreakpointName = keyof typeof BREAKPOINTS;
export type OptionalBreakpointName = keyof typeof OPTIONAL_BREAKPOINTS;

/** Smallest screen the base layer is designed for, in px. */
export const MIN_VIEWPORT = 320;

/** The media query for a breakpoint, `min-width` only (mobile-first). */
export function breakpointQuery(
  name: BreakpointName | OptionalBreakpointName,
): string {
  const px = name === "xs" ? OPTIONAL_BREAKPOINTS.xs : BREAKPOINTS[name];
  return `(min-width: ${px}px)`;
}
