import {
  adjustColors,
  BASE_SIZE_MAX,
  BASE_SIZE_MIN,
  BUTTON_STYLES,
  CUSTOM_TEMPLATE_ID,
  findCuratedFont,
  FONT_PAIRINGS,
  generateDarkPalette,
  generatePalette,
  MOTION_STEPS,
  pairingToFonts,
  RADIUS_STEPS,
  SHADOW_STEPS,
  siteSpecSchema,
  TYPE_SCALE_RATIOS,
  type ColorAdjustment,
  type DesignTokens,
  type FontRole,
  type SiteSpec,
} from "@/spec";
import { hexColorSchema } from "@/spec/primitives";
import type { EditRefusal } from "./transforms";

/**
 * The design token edits of P4.5, as pure functions: spec in, new spec out.
 * Same rules as `transforms.ts`: nothing is mutated or saved, every result is
 * parsed with `siteSpecSchema`, a refusal is returned with a reason and
 * nothing throws.
 *
 * **Scales only.** Every control here takes a step of a scale (`TYPE_SCALE_RATIOS`,
 * `RADIUS_STEPS`, ...), a curated font (`findCuratedFont`) or a colour. The
 * check is made here, not only by the schema: a ratio of 1.3 would pass no
 * schema, but a font such as `Comic Sans` would, and only the curated list is
 * loaded by the renderer. Spacing is pinned and has no control.
 *
 * **Template rule (P4.5).** A change to any token sets `design.template` to
 * `custom`: the site no longer matches the preset, so a regeneration must not
 * claim it does (`findTemplate("custom")` is `undefined`, P3.6 then falls back
 * to the default template). An edit that changes nothing is `unchanged` and
 * leaves the template alone.
 */

export type TokenColorKey =
  | "primary"
  | "secondary"
  | "background"
  | "text"
  | "success"
  | "warning"
  | "error"
  | "info";

/**
 * Which palette an edit is for (P3.20a): `light` is `design.tokens.colors`,
 * the site's main palette (dark already on a dark-only site); `dark` is
 * `design.tokens.darkColors`, the second palette of a site with a theme switch.
 */
export type PaletteTheme = "light" | "dark";

export type TokenEditResult<Extra = object> =
  ({ ok: true; spec: SiteSpec } & Extra) | { ok: false; reason: EditRefusal };

const refuse = (reason: EditRefusal): { ok: false; reason: EditRefusal } => ({
  ok: false,
  reason,
});

/** Tokens after `change`, on a copy. */
function withTokens(
  spec: SiteSpec,
  change: (tokens: DesignTokens) => void,
): TokenEditResult {
  const tokens = structuredClone(spec.design.tokens);
  change(tokens);
  if (JSON.stringify(tokens) === JSON.stringify(spec.design.tokens)) {
    return refuse("unchanged");
  }
  const parsed = siteSpecSchema.safeParse({
    ...spec,
    design: { ...spec.design, template: CUSTOM_TEMPLATE_ID, tokens },
  });
  return parsed.success ? { ok: true, spec: parsed.data } : refuse("invalid");
}

/**
 * Set one colour. `hex` is any case; it is stored in lower case. With `dark`
 * the colour is set in the dark palette, which the site must have.
 */
export function setColor(
  spec: SiteSpec,
  key: TokenColorKey,
  hex: string,
  theme: PaletteTheme = "light",
): TokenEditResult {
  if (!hexColorSchema.safeParse(hex).success) return refuse("invalid");
  if (theme === "dark" && !spec.design.tokens.darkColors) {
    return refuse("invalid");
  }
  const value = hex.toLowerCase();
  return withTokens(spec, (tokens) => {
    const colors = theme === "dark" ? tokens.darkColors! : tokens.colors;
    if (key === "primary" || key === "secondary") colors[key] = value;
    else if (key === "background" || key === "text") colors[key] = value;
    else colors.states[key] = value;
  });
}

export interface PaletteInfo {
  /** The colours the contrast checker moved to reach AA; empty when none. */
  adjustments: readonly ColorAdjustment[];
}

/**
 * A whole palette from one primary colour: `adjustColors(generatePalette(primary))`,
 * the same call the questionnaire makes (P3.4), so a pale primary is moved to
 * the nearest shade that passes and the result always passes the checker.
 * Replaces every colour.
 */
export function applyPalette(
  spec: SiteSpec,
  primary: string,
): TokenEditResult<PaletteInfo> {
  if (!hexColorSchema.safeParse(primary).success) return refuse("invalid");
  const { colors, adjustments } = adjustColors(generatePalette(primary));
  const result = withTokens(spec, (tokens) => {
    tokens.colors = colors;
  });
  return result.ok ? { ...result, adjustments } : result;
}

/**
 * Take the contrast checker's suggested shade for every colour that fails
 * (`adjustColors`), in the main palette or, with `dark`, the dark one. The
 * background and every passing colour stay as they are. `unchanged` when
 * nothing fails.
 */
export function applyContrastFixes(
  spec: SiteSpec,
  theme: PaletteTheme = "light",
): TokenEditResult<PaletteInfo> {
  const current =
    theme === "dark"
      ? spec.design.tokens.darkColors
      : spec.design.tokens.colors;
  if (!current) return refuse("invalid");
  const { colors, adjustments } = adjustColors(current);
  const result = withTokens(spec, (tokens) => {
    if (theme === "dark") tokens.darkColors = colors;
    else tokens.colors = colors;
  });
  return result.ok ? { ...result, adjustments } : result;
}

/**
 * A dark theme for the site (P3.20a): a dark palette made from the main
 * primary, `adjustColors(generateDarkPalette(primary))`, the questionnaire's
 * "Light and Dark" palette, so it passes every check. Replaces a dark palette
 * that is there (`unchanged` when it is already that one). The site then gets
 * the switch.
 */
export function addDarkTheme(spec: SiteSpec): TokenEditResult<PaletteInfo> {
  const { colors, adjustments } = adjustColors(
    generateDarkPalette(spec.design.tokens.colors.primary),
  );
  const result = withTokens(spec, (tokens) => {
    tokens.darkColors = colors;
  });
  return result.ok ? { ...result, adjustments } : result;
}

/** Take the dark palette away: the site has one theme again, and no switch. */
export function removeDarkTheme(spec: SiteSpec): TokenEditResult {
  return withTokens(spec, (tokens) => {
    delete tokens.darkColors;
  });
}

/** One family for the heading or the body font: it must be on the curated list. */
export function setFont(
  spec: SiteSpec,
  role: FontRole,
  family: string,
): TokenEditResult {
  const font = typeof family === "string" ? findCuratedFont(family) : undefined;
  if (!font) return refuse("not-curated");
  return withTokens(spec, ({ fonts }) => {
    fonts[role] = { family: font.family, source: "google" };
  });
}

/** Both fonts from a curated pairing, by its id. */
export function setFontPairing(
  spec: SiteSpec,
  pairingId: string,
): TokenEditResult {
  const pairing = FONT_PAIRINGS.find((candidate) => candidate.id === pairingId);
  if (!pairing) return refuse("not-curated");
  return withTokens(spec, (tokens) => {
    tokens.fonts = pairingToFonts(pairing);
  });
}

export function setTypeRatio(spec: SiteSpec, ratio: number): TokenEditResult {
  const step = TYPE_SCALE_RATIOS.find((candidate) => candidate === ratio);
  if (step === undefined) return refuse("not-on-scale");
  return withTokens(spec, ({ typeScale }) => {
    typeScale.ratio = step;
  });
}

/** Body size in whole px, from 16 to 24. */
export function setBaseSize(spec: SiteSpec, size: number): TokenEditResult {
  if (!Number.isInteger(size) || size < BASE_SIZE_MIN || size > BASE_SIZE_MAX) {
    return refuse("not-on-scale");
  }
  return withTokens(spec, ({ typeScale }) => {
    typeScale.baseSize = size;
  });
}

export function setFluid(spec: SiteSpec, fluid: boolean): TokenEditResult {
  if (typeof fluid !== "boolean") return refuse("not-on-scale");
  return withTokens(spec, ({ typeScale }) => {
    typeScale.fluid = fluid;
  });
}

function pick<T extends string>(
  steps: readonly T[],
  value: string,
): T | undefined {
  return steps.find((step) => step === value);
}

export function setRadius(spec: SiteSpec, value: string): TokenEditResult {
  const step = pick(RADIUS_STEPS, value);
  if (!step) return refuse("not-on-scale");
  return withTokens(spec, (tokens) => {
    tokens.radius = step;
  });
}

export function setShadows(spec: SiteSpec, value: string): TokenEditResult {
  const step = pick(SHADOW_STEPS, value);
  if (!step) return refuse("not-on-scale");
  return withTokens(spec, (tokens) => {
    tokens.shadows = step;
  });
}

export function setButtonStyle(spec: SiteSpec, value: string): TokenEditResult {
  const step = pick(BUTTON_STYLES, value);
  if (!step) return refuse("not-on-scale");
  return withTokens(spec, (tokens) => {
    tokens.buttonStyle = step;
  });
}

export function setMotion(spec: SiteSpec, value: string): TokenEditResult {
  const step = pick(MOTION_STEPS, value);
  if (!step) return refuse("not-on-scale");
  return withTokens(spec, (tokens) => {
    tokens.motion = step;
  });
}
