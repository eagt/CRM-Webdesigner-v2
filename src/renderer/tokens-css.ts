import {
  fontFallbackStack,
  tokensSchema,
  type ButtonStyle,
  type DesignTokens,
  type MotionStep,
  type RadiusStep,
  type ShadowStep,
} from "@/spec";
import { remFromPx, typeScaleSteps, typeStepValue } from "./type-scale";

/**
 * Design tokens to CSS (P2.4): `design.tokens` in, one plain static stylesheet
 * out. Section components read only the custom properties defined here, never a
 * raw colour, font or space (CLAUDE.md, principle 3).
 *
 * Pure string-building: no React, no network, no clock, no randomness. The same
 * tokens give the same bytes, so the preview, the published site and the export
 * (which reuses this file) cannot drift. The output is ordinary CSS, so it runs
 * on any host without our servers.
 *
 * **Safe by construction.** The tokens are parsed with `tokensSchema` first and
 * the parsed copy is what is written. A font name with a quote or a brace, a
 * colour that is not `#rrggbb`, or a scale value off its list never reaches the
 * output: the call throws a `RangeError` naming the paths instead. A valid
 * `DesignTokens` never throws, and the input is never changed.
 */

/** Custom properties in the order they are written. */
export type CssVariables = Record<string, string>;

// ---------------------------------------------------------------------------
// Fixed values behind the step names
// ---------------------------------------------------------------------------

/**
 * Corner radius of controls (buttons, inputs, badges) and of surfaces (cards,
 * images, panels) for each `radius` step. `full` makes controls pills but keeps
 * large surfaces from becoming stadium shapes.
 */
export const RADIUS_VALUES = {
  none: { control: "0", surface: "0" },
  sm: { control: "0.25rem", surface: "0.5rem" },
  md: { control: "0.5rem", surface: "1rem" },
  lg: { control: "1rem", surface: "1.5rem" },
  full: { control: "9999px", surface: "1.5rem" },
} as const satisfies Record<RadiusStep, { control: string; surface: string }>;

const SHADOW_SM = "0 1px 2px 0 rgb(0 0 0 / 0.08), 0 1px 3px 0 rgb(0 0 0 / 0.1)";
const SHADOW_MD =
  "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)";
const SHADOW_LG =
  "0 10px 15px -3px rgb(0 0 0 / 0.12), 0 4px 6px -4px rgb(0 0 0 / 0.1)";
const SHADOW_XL =
  "0 20px 25px -5px rgb(0 0 0 / 0.14), 0 8px 10px -6px rgb(0 0 0 / 0.1)";

/**
 * Elevation of a resting surface and of a raised one (hover, menus) for each
 * `shadows` step. The raised shadow is always one level above the resting one.
 */
export const SHADOW_VALUES = {
  none: { surface: "none", raised: "none" },
  sm: { surface: SHADOW_SM, raised: SHADOW_MD },
  md: { surface: SHADOW_MD, raised: SHADOW_LG },
  lg: { surface: SHADOW_LG, raised: SHADOW_XL },
} as const satisfies Record<ShadowStep, { surface: string; raised: string }>;

/**
 * What `motion` means: how long a transition lasts and how far a small slide
 * travels. `none` is zero, so components that use the properties simply do not
 * move.
 */
export const MOTION_VALUES = {
  none: { duration: "0ms", distance: "0" },
  subtle: { duration: "200ms", distance: "0.5rem" },
} as const satisfies Record<MotionStep, { duration: string; distance: string }>;

/** Easing used with `--motion-duration`. */
const MOTION_EASING = "cubic-bezier(0.2, 0, 0, 1)";

/** Line heights: body copy (WCAG 1.4.12 text spacing starts at 1.5) and headings. */
const LEADING_BODY = "1.5";
const LEADING_TIGHT = "1.2";

/** Share of the primary mixed into the background for a `soft` button. */
const SOFT_BUTTON_TINT = "8%";

// ---------------------------------------------------------------------------
// Variables
// ---------------------------------------------------------------------------

function buttonVariables(style: ButtonStyle): CssVariables {
  switch (style) {
    case "solid":
      return {
        "--button-bg": "var(--color-primary)",
        "--button-fg": "var(--color-background)",
        "--button-border": "var(--color-primary)",
      };
    case "outline":
      return {
        "--button-bg": "transparent",
        "--button-fg": "var(--color-primary)",
        "--button-border": "var(--color-primary)",
      };
    case "soft":
      return {
        "--button-bg": `color-mix(in srgb, var(--color-primary) ${SOFT_BUTTON_TINT}, var(--color-background))`,
        "--button-fg": "var(--color-text)",
        "--button-border": "transparent",
      };
  }
}

/**
 * The family name as a CSS string, then the fallbacks for its category (P2.5:
 * serif families fall back to Georgia, everything else to the system UI font).
 * The name is already known to be safe; the fallbacks are constants.
 */
export const fontStack = (font: DesignTokens["fonts"]["heading"]): string =>
  `"${font.family}", ${fontFallbackStack(font)}`;

/** Throws when the tokens are not valid; otherwise returns a parsed copy. */
function parseTokens(tokens: DesignTokens): DesignTokens {
  const result = tokensSchema.safeParse(tokens);
  if (result.success) return result.data;
  const problems = result.error.issues
    .map((issue) => `tokens.${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new RangeError(`Invalid design tokens: ${problems}`);
}

/**
 * Every custom property for a set of tokens, name to value, in a fixed order:
 *
 * - `--color-primary|secondary|background|text|success|warning|error|info`
 * - `--font-heading`, `--font-body` (quoted family, then the fallback stack of
 *   its category: `system-ui, sans-serif` or `Georgia, "Times New Roman", serif`)
 * - `--text-sm|base|lg|xl|2xl|3xl|4xl` (see `type-scale.ts`)
 * - `--leading-body`, `--leading-tight`
 * - `--space-4|8|16|24|32|48|64|96` in `rem`
 * - `--radius-control`, `--radius-surface`
 * - `--shadow-surface`, `--shadow-raised`
 * - `--button-bg|fg|border` (from `buttonStyle`)
 * - `--motion-duration`, `--motion-distance`, `--motion-easing`
 *
 * Throws a `RangeError` if the tokens are not valid (see the file comment).
 */
export function tokensToCssVariables(tokens: DesignTokens): CssVariables {
  const t = parseTokens(tokens);
  const vars: CssVariables = {};

  const { colors } = t;
  vars["--color-primary"] = colors.primary.toLowerCase();
  vars["--color-secondary"] = colors.secondary.toLowerCase();
  vars["--color-background"] = colors.background.toLowerCase();
  vars["--color-text"] = colors.text.toLowerCase();
  for (const state of ["success", "warning", "error", "info"] as const) {
    vars[`--color-${state}`] = colors.states[state].toLowerCase();
  }

  vars["--font-heading"] = fontStack(t.fonts.heading);
  vars["--font-body"] = fontStack(t.fonts.body);

  for (const step of typeScaleSteps(t.typeScale)) {
    vars[`--text-${step.name}`] = typeStepValue(step);
  }
  vars["--leading-body"] = LEADING_BODY;
  vars["--leading-tight"] = LEADING_TIGHT;

  for (const px of t.spacing.scale) vars[`--space-${px}`] = remFromPx(px);

  vars["--radius-control"] = RADIUS_VALUES[t.radius].control;
  vars["--radius-surface"] = RADIUS_VALUES[t.radius].surface;

  vars["--shadow-surface"] = SHADOW_VALUES[t.shadows].surface;
  vars["--shadow-raised"] = SHADOW_VALUES[t.shadows].raised;

  Object.assign(vars, buttonVariables(t.buttonStyle));

  vars["--motion-duration"] = MOTION_VALUES[t.motion].duration;
  vars["--motion-distance"] = MOTION_VALUES[t.motion].distance;
  vars["--motion-easing"] = MOTION_EASING;

  return vars;
}

/** The colour variables of a palette, in the order `tokensToCssVariables` writes them. */
function colorVariables(colors: DesignTokens["colors"]): CssVariables {
  return {
    "--color-primary": colors.primary.toLowerCase(),
    "--color-secondary": colors.secondary.toLowerCase(),
    "--color-background": colors.background.toLowerCase(),
    "--color-text": colors.text.toLowerCase(),
    ...Object.fromEntries(
      (["success", "warning", "error", "info"] as const).map((state) => [
        `--color-${state}`,
        colors.states[state].toLowerCase(),
      ]),
    ),
  };
}

const declarations = (vars: CssVariables, indent: string): string =>
  Object.entries(vars)
    .map(([name, value]) => `${indent}${name}: ${value};`)
    .join("\n");

/**
 * The whole stylesheet for a set of tokens:
 *
 * 1. `:root` with every custom property.
 * 2. One `body` rule that applies the body font, the body size (`--text-base`,
 *    at least 16px), the text and background colours and the body line height.
 *    It is the only element rule here; the sections own everything else.
 * 3. The `prefers-reduced-motion: reduce` rule (WCAG 2.3.3): the motion
 *    properties go to zero and any animation, transition or smooth scroll is
 *    cut short. It is written for every `motion` value, so a visitor who asks
 *    for less motion never gets any, even if a later section ignores the token.
 *
 * Plain CSS, no `@import`, no `url()`: it only names the fonts. How a visitor's
 * browser gets them is `googleFontsCssUrl` (`@/spec`), injected by the page (P2.8).
 */
export function tokensToCss(tokens: DesignTokens): string {
  const vars = tokensToCssVariables(tokens);
  const dark = parseTokens(tokens).darkColors;
  const darkVars = dark ? colorVariables(dark) : null;
  return [
    "/* Generated from the design tokens. Do not edit by hand. */",
    ":root {",
    declarations(vars, "  "),
    "}",
    "",
    // A site with a dark palette (P3.13): the dark colours when the visitor
    // chose dark, or has not chosen and their device prefers it; the light
    // ones, as above, otherwise. `color-scheme` makes the browser's own
    // controls and scrollbars follow.
    ...(darkVars
      ? [
          ':root[data-theme="light"] {',
          "  color-scheme: light;",
          "}",
          "",
          ':root[data-theme="dark"] {',
          "  color-scheme: dark;",
          declarations(darkVars, "  "),
          "}",
          "",
          "@media (prefers-color-scheme: dark) {",
          '  :root:not([data-theme="light"]) {',
          "    color-scheme: dark;",
          declarations(darkVars, "    "),
          "  }",
          "}",
          "",
        ]
      : []),
    "body {",
    "  margin: 0;",
    "  background: var(--color-background);",
    "  color: var(--color-text);",
    "  font-family: var(--font-body);",
    "  font-size: var(--text-base);",
    "  line-height: var(--leading-body);",
    "}",
    "",
    "@media (prefers-reduced-motion: reduce) {",
    "  :root {",
    declarations(
      { "--motion-duration": "0ms", "--motion-distance": "0" },
      "    ",
    ),
    "  }",
    "",
    "  *,",
    "  *::before,",
    "  *::after {",
    "    animation-duration: 0.01ms !important;",
    "    animation-iteration-count: 1 !important;",
    "    transition-duration: 0.01ms !important;",
    "    scroll-behavior: auto !important;",
    "  }",
    "}",
    "",
  ].join("\n");
}
