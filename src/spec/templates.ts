import type { PageOption } from "./questionnaire";
import type { sectionVariants, SectionType } from "./sections";
import type { DesignTokens } from "./tokens";

/**
 * Templates (brief section 6, P3.5): a preset bundle of design tokens, one
 * variant per section type and a default section order for each kind of page.
 * A template is plain, frozen data. Nothing here reads a spec, calls an API or
 * draws anything: the questionnaire path (`starterSpec`, `planContent`,
 * `applyContent`) reads it to decide what to build, and the result is an
 * ordinary spec that stores only `design.template` (the id) beside the tokens
 * and sections themselves. Once built, the spec stands alone: the template is a
 * way to fill and style the spec, never something a site depends on.
 *
 * What a template owns, and what the brand owns:
 *
 * - **Tokens.** A complete `DesignTokens`. The brand (P3.4) is laid over it by
 *   `brandToTokens(brand, template)`: the brand's colour wins over the
 *   template's colours (the whole palette is generated from it), and the brand's
 *   font choice wins over the template's fonts. The template owns the rest: the
 *   type scale, spacing, radius, shadows, button style and motion. The
 *   template's own colours and fonts are what a site gets when nothing was
 *   chosen (no brand colour), and what a later flow without a questionnaire
 *   (a URL scrape, P7) starts from. They pass the same AA checks as any palette.
 * - **Variants.** One per section type the questionnaire path writes. Each is a
 *   variant that looks right without a photo, because the AI writes no media:
 *   the template never picks a variant that needs an image or footer links to
 *   look finished.
 * - **Section order.** For each kind of page, the order its sections go in. The
 *   home page lists every section a one-page site folds into it; the other pages
 *   list the one section they hold. The footer is not listed: every page ends
 *   with it.
 *
 * `design.template` holds the template id, or `custom` for a site that follows
 * no template (everything stored before P3.5, or a site whose tokens were
 * changed by hand in the editor, P4.5). A template id the code does not know is
 * still valid in a spec (the field is plain text), and `findTemplate` returns
 * `undefined` for it, so a caller falls back to `DEFAULT_TEMPLATE` for what it
 * generates and leaves the stored tokens alone.
 *
 * Adding a template is additive. Changing a template's data later does not
 * change a site already built from it (the values were copied into the spec).
 * Changing the type of a field here is not a schema change: this is code, not
 * the spec, so no `schemaVersion` bump.
 */

/** `design.template` of a site that follows no template. */
export const CUSTOM_TEMPLATE_ID = "custom";

type VariantOf<T extends SectionType> = (typeof sectionVariants)[T][number];

/** The variant of every section type the questionnaire and URL paths write (a custom section has one). */
export interface TemplateVariants {
  hero: VariantOf<"hero">;
  about: VariantOf<"about">;
  services: VariantOf<"services">;
  features: VariantOf<"features">;
  team: VariantOf<"team">;
  testimonials: VariantOf<"testimonials">;
  pricing: VariantOf<"pricing">;
  gallery: VariantOf<"gallery">;
  faq: VariantOf<"faq">;
  cta: VariantOf<"cta">;
  contact: VariantOf<"contact">;
  footer: VariantOf<"footer">;
}

export interface SiteTemplate {
  /** Stable id, stored in `design.template`. Lower-case letters, digits, hyphens. */
  readonly id: string;
  /** For people (the template picker, P10). */
  readonly name: string;
  readonly description: string;
  readonly tokens: DesignTokens;
  readonly variants: Readonly<TemplateVariants>;
  /**
   * The default section order of each kind of page, footer excluded (it always
   * comes last). A section type that is not listed for a page goes after the
   * listed ones, in the order it was given.
   */
  readonly sectionOrder: Readonly<Record<PageOption, readonly SectionType[]>>;
}

function deepFreeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) {
    if (typeof child === "object" && child !== null) deepFreeze(child);
  }
  return Object.freeze(value);
}

/**
 * **Essential**: a calm, rounded, general-purpose small-business site. A deep
 * teal on a very light tint of it, Manrope headings over Source Sans 3 text, an
 * 18px body on a minor-third scale (fluid, so headings stay modest on a phone),
 * large corners, a medium shadow, solid buttons and subtle motion.
 *
 * The palette is written out, not generated at run time, so it cannot change
 * when the palette generator is tuned. It is `generatePalette("#0f766e")`
 * (nothing adjusted: the primary is 5.5:1 on the background) and a test checks
 * that it passes `checkContrast`.
 *
 * Home reads: hero, what we do (services), why us (features), who we are
 * (about), anything else the old site said (custom), its pictures (gallery),
 * the people (team), what
 * customers say (testimonials), prices (pricing), questions (faq), a call to
 * action when contact has its own page (cta), get in touch (contact), then the
 * footer. Features, custom, gallery, team, testimonials and pricing come from
 * a URL import only (P8.6b, P8.6c). Services before about because a visitor to a
 * small business site first wants to know what is offered.
 *
 * The variants are the ones that need nothing the AI cannot write: a centred
 * hero (a split or background hero wants a photo), the text-only about (the
 * image variants want one), a card grid for services, the split contact (text
 * beside the form or the details), the accordion FAQ (short when closed), the
 * banner CTA (text and buttons, no picture) and the simple footer (the columns footer
 * wants footer links, and the starter spec has none).
 */
const essential: SiteTemplate = {
  id: "essential",
  name: "Essential",
  description:
    "A calm, rounded layout for a small business: services first, then who you are, then how to get in touch.",
  tokens: {
    colors: {
      primary: "#0f766e",
      secondary: "#506563",
      background: "#f7fdfc",
      text: "#242a29",
      states: {
        success: "#118226",
        warning: "#986600",
        error: "#d22e2c",
        info: "#0072c5",
      },
    },
    fonts: {
      heading: { family: "Manrope", source: "google" },
      body: { family: "Source Sans 3", source: "google" },
    },
    typeScale: { baseSize: 18, ratio: 1.2, fluid: true },
    spacing: { scale: [4, 8, 16, 24, 32, 48, 64, 96] },
    radius: "lg",
    shadows: "md",
    buttonStyle: "solid",
    motion: "subtle",
  },
  variants: {
    hero: "centered",
    about: "text",
    services: "grid",
    features: "grid",
    team: "grid",
    testimonials: "grid",
    pricing: "cards",
    gallery: "grid",
    faq: "accordion",
    cta: "banner",
    contact: "split",
    footer: "simple",
  },
  sectionOrder: {
    home: [
      "hero",
      "services",
      "features",
      "about",
      "custom",
      "gallery",
      "team",
      "testimonials",
      "pricing",
      "faq",
      "cta",
      "contact",
    ],
    about: ["about"],
    services: ["services"],
    contact: ["contact"],
  },
};

/**
 * Every template, in the order a picker shows them. The first is
 * `DEFAULT_TEMPLATE`. More arrive with P10.
 */
export const TEMPLATES: readonly SiteTemplate[] = Object.freeze([
  deepFreeze(essential),
]);

/** The template a new questionnaire site gets. */
export const DEFAULT_TEMPLATE: SiteTemplate = TEMPLATES[0]!;

/** The template with this id, or `undefined` (`custom`, or an id this code does not know). */
export function findTemplate(id: string): SiteTemplate | undefined {
  return TEMPLATES.find((template) => template.id === id);
}

/** A fresh, editable copy of a template's tokens. */
export function templateTokens(template: SiteTemplate): DesignTokens {
  return structuredClone(template.tokens);
}

/**
 * `types` (the sections a page holds, in any order) in the template's order for
 * this kind of page. Stable: a type the template does not list for the page
 * keeps its given order, after the listed ones. Returns a new array.
 */
export function orderSections<T extends SectionType>(
  template: SiteTemplate,
  page: PageOption,
  types: readonly T[],
): T[] {
  const listed = template.sectionOrder[page];
  const rank = (type: T) => {
    const index = listed.indexOf(type);
    return index === -1 ? listed.length : index;
  };
  return types
    .map((type, position) => ({ type, position }))
    .sort((a, b) => rank(a.type) - rank(b.type) || a.position - b.position)
    .map(({ type }) => type);
}
