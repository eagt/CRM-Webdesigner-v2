import {
  adjustColors,
  findTemplate,
  generateDarkPalette,
  siteSpecSchema,
  templateTokens,
  type DesignTokens,
  type SiteSpec,
  type SiteTemplate,
} from "@/spec";
import type { EditRefusal } from "./transforms";

/**
 * Switching the template of a site (P10.2), as a pure function: spec in, new
 * spec out, parsed with `siteSpecSchema`, nothing mutated or saved. Saving the
 * draft is what makes a switch a version, like every other edit.
 *
 * **What a switch changes:** `design.template`, `design.tokens` and each
 * section's `variant` (for the types a template has a variant for). **What it
 * never touches:** content, text styles and boxes, media, forms, navigation,
 * SEO, the order of pages and sections. The template's own section order is a
 * choice made when a site is built; a person's moves are theirs.
 *
 * **Tokens.** The type scale, spacing, radius, shadows, button style and motion
 * always come from the new template. Colours and fonts are the person's brand:
 *
 * - When they are exactly what the current template gives (nothing was chosen
 *   or edited), they "follow" the template and the new template's are taken.
 * - When they differ (a brand colour from the questionnaire, a font picked in
 *   the editor, a hand edit) they are "own" and stay, unless the caller asks
 *   for the template's (`keepColours: false`, `keepFonts: false`).
 * - A site that follows no known template (`custom`, or an id this code does
 *   not know) has no base to compare with, so its colours and fonts count as
 *   the person's.
 * - A dark palette stays with the colours that stay; when the colours follow
 *   the template, it is made again from the new primary (as `addDarkTheme`).
 *
 * `replacedByHand` names the parts a switch would overwrite that the person
 * set, so the screen can ask first. A token edit sets `design.template` to
 * `custom` (P4.5), so after any hand edit the base is unknown and every part
 * that differs from the new template is named.
 */

export type TemplateRefusal = EditRefusal | "unknown-template";

export type TemplateSwitchResult =
  { ok: true; spec: SiteSpec } | { ok: false; reason: TemplateRefusal };

/** The tokens a template always owns. */
export const TEMPLATE_OWNED_TOKENS = [
  "typeScale",
  "spacing",
  "radius",
  "shadows",
  "buttonStyle",
  "motion",
] as const;
export type TemplateOwnedToken = (typeof TEMPLATE_OWNED_TOKENS)[number];

/** A part of the tokens a switch can replace. */
export type TokenPart = TemplateOwnedToken | "colours" | "fonts";

export interface TemplateSwitchOptions {
  /** Keep the site's colours. Default: keep them when they are the person's. */
  keepColours?: boolean;
  /** Keep the site's fonts. Default: keep them when they are the person's. */
  keepFonts?: boolean;
}

export interface TemplateSwitchPlan {
  /** `follow`: what the current template gives. `own`: the person's. */
  colours: "follow" | "own";
  fonts: "follow" | "own";
  /** Template-owned tokens that differ from the current template's (edited by hand). */
  edited: TemplateOwnedToken[];
  /** The site follows no known template, so nothing can be compared. */
  unknownBase: boolean;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** How the site's colours and fonts relate to its current template. */
export function planTemplateSwitch(spec: SiteSpec): TemplateSwitchPlan {
  const base = findTemplate(spec.design.template);
  const tokens = spec.design.tokens;
  if (!base) {
    return { colours: "own", fonts: "own", edited: [], unknownBase: true };
  }
  const colourSame =
    same(tokens.colors, base.tokens.colors) &&
    // A dark palette made from the primary is still the template's.
    (tokens.darkColors === undefined ||
      same(
        tokens.darkColors,
        adjustColors(generateDarkPalette(base.tokens.colors.primary)).colors,
      ));
  return {
    colours: colourSame ? "follow" : "own",
    fonts: same(tokens.fonts, base.tokens.fonts) ? "follow" : "own",
    edited: TEMPLATE_OWNED_TOKENS.filter(
      (key) => !same(tokens[key], base.tokens[key]),
    ),
    unknownBase: false,
  };
}

function keeps(
  plan: TemplateSwitchPlan,
  options: TemplateSwitchOptions,
): { colours: boolean; fonts: boolean } {
  return {
    colours: options.keepColours ?? plan.colours === "own",
    fonts: options.keepFonts ?? plan.fonts === "own",
  };
}

/** The tokens after a switch to `target`. */
function switchedTokens(
  spec: SiteSpec,
  target: SiteTemplate,
  options: TemplateSwitchOptions,
): DesignTokens {
  const keep = keeps(planTemplateSwitch(spec), options);
  const current = spec.design.tokens;
  const next = templateTokens(target);
  if (keep.colours) {
    next.colors = structuredClone(current.colors);
    if (current.darkColors) {
      next.darkColors = structuredClone(current.darkColors);
    }
  } else if (current.darkColors) {
    next.darkColors = adjustColors(
      generateDarkPalette(next.colors.primary),
    ).colors;
  }
  if (keep.fonts) next.fonts = structuredClone(current.fonts);
  return next;
}

/**
 * The parts of the tokens the person set that a switch to `templateId` would
 * overwrite, for a confirmation. Empty when nothing of theirs is lost: either
 * nothing was edited, or what they set is already what the template gives.
 */
export function replacedByHand(
  spec: SiteSpec,
  templateId: string,
  options: TemplateSwitchOptions = {},
): TokenPart[] {
  const target = findTemplate(templateId);
  if (!target) return [];
  const plan = planTemplateSwitch(spec);
  const keep = keeps(plan, options);
  const tokens = spec.design.tokens;
  const parts: TokenPart[] = [];
  for (const key of TEMPLATE_OWNED_TOKENS) {
    const theirs = plan.unknownBase || plan.edited.includes(key);
    if (theirs && !same(tokens[key], target.tokens[key])) parts.push(key);
  }
  if (!keep.colours && plan.colours === "own") {
    if (!same(tokens.colors, target.tokens.colors)) parts.push("colours");
  }
  if (!keep.fonts && plan.fonts === "own") {
    if (!same(tokens.fonts, target.tokens.fonts)) parts.push("fonts");
  }
  return parts;
}

/**
 * Switch the site to template `templateId`. Refuses `unknown-template` for an
 * id that is not in `TEMPLATES` (`custom` included), and `unchanged` when the
 * result would be the same spec (so the same switch twice is a no-op).
 */
export function switchTemplate(
  spec: SiteSpec,
  templateId: string,
  options: TemplateSwitchOptions = {},
): TemplateSwitchResult {
  const target = findTemplate(templateId);
  if (!target) return { ok: false, reason: "unknown-template" };
  const next = {
    ...spec,
    design: {
      ...spec.design,
      template: target.id,
      tokens: switchedTokens(spec, target, options),
    },
    pages: spec.pages.map((page) => ({
      ...page,
      sections: page.sections.map((section) => {
        const variant =
          target.variants[section.type as keyof typeof target.variants];
        return variant === undefined ? section : { ...section, variant };
      }),
    })),
  };
  if (same(next, spec)) return { ok: false, reason: "unchanged" };
  const parsed = siteSpecSchema.safeParse(next);
  return parsed.success
    ? { ok: true, spec: parsed.data }
    : { ok: false, reason: "invalid" };
}
