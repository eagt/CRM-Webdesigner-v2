import { z } from "zod";
import { brandPalette } from "./brand";
import { hexToOklch } from "./color";
import { checkContrast, type ContrastReport } from "./contrast";
import {
  FONT_PAIRINGS,
  findCuratedFont,
  isCuratedFamily,
  type FontCategory,
  type FontPairing,
  type FontRole,
} from "./fonts";
import { hexColorSchema } from "./primitives";
import {
  DEFAULT_TEMPLATE,
  templateTokens,
  type SiteTemplate,
} from "./templates";
import type { DesignTokens } from "./tokens";

/**
 * The confirm step of the URL path (P7.5): the colours and fonts the scraper
 * counted (P7.2, `src/scrape/extract.ts`) become a suggested brand colour and
 * a font pairing, the person reviews and changes them, and the choice becomes
 * the `colors` and `fonts` of `design.tokens`.
 *
 * Pure and deterministic, with no input but its arguments, so the confirm
 * screen can run it in the browser and the server can run it again on what
 * the screen sends back. The input types are declared here, not imported from
 * `src/scrape` (this folder imports nothing); `SiteExtract`'s `colours` and
 * `fonts` fit them.
 *
 * - **Colour:** only chromatic colours can be the brand's (white, black and
 *   greys are page and text colours, never a brand). The page's `theme-color`
 *   comes first when it is one, because the site declared it; then the others
 *   by how often the site uses them (background, text and accent uses added
 *   up), ties by code. The first is suggested. With none, the template's
 *   palette is kept.
 * - **Palette:** the chosen colour goes through `brandPalette` (the
 *   questionnaire's path: `generatePalette`, then `adjustColors`), so the rest
 *   of the palette is generated from it and a colour too light to read is
 *   moved to the nearest shade that passes the P2.3 checks. Light theme only.
 * - **Fonts:** the most used family is read as the body, the next as the
 *   headings (the same family for both when there is one). A listed family
 *   offered for its role is used as it is. Any other is replaced from the
 *   listed pairing that best fits by category (serif or sans-serif), so only
 *   listed families are ever loaded. With no font, the template's are kept.
 */

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export interface ScrapedColourUse {
  readonly hex: string;
  readonly count: number;
}

/** What the scraper counted (the shape of `ExtractedColours`). */
export interface ScrapedColours {
  readonly themeColor?: string | undefined;
  readonly background: readonly ScrapedColourUse[];
  readonly text: readonly ScrapedColourUse[];
  readonly accent: readonly ScrapedColourUse[];
}

/** One family the scraper found (the shape of `ExtractedFont`), most used first. */
export interface ScrapedFont {
  readonly family: string;
  readonly count: number;
  readonly googleFonts: boolean;
}

export interface ScrapedStyleInput {
  readonly colours: ScrapedColours;
  readonly fonts: readonly ScrapedFont[];
}

// ---------------------------------------------------------------------------
// Brand colour
// ---------------------------------------------------------------------------

/**
 * The least OKLCH chroma a brand colour has. Below it a colour reads as white,
 * black or grey (a slate such as `#1e293b` has about 0.04 and still counts).
 */
export const MIN_BRAND_CHROMA = 0.04;

/** How many colours the confirm screen offers. */
export const MAX_COLOUR_CANDIDATES = 6;

export interface ColourCandidate {
  /** Lower-case `#rrggbb`. */
  readonly hex: string;
  /** Uses on the source, added up over backgrounds, text and accents. */
  readonly count: number;
  /** The page's `theme-color`. */
  readonly themeColor: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;

const isBrandColour = (hex: string) => hexToOklch(hex).c >= MIN_BRAND_CHROMA;

/** The colours that could be the brand's, best first. See the file comment. */
export function brandColourCandidates(
  colours: ScrapedColours,
): ColourCandidate[] {
  const counts = new Map<string, number>();
  for (const use of [
    ...colours.background,
    ...colours.text,
    ...colours.accent,
  ]) {
    if (!HEX.test(use.hex)) continue;
    const hex = use.hex.toLowerCase();
    counts.set(hex, (counts.get(hex) ?? 0) + Math.max(0, use.count));
  }

  const theme =
    colours.themeColor && HEX.test(colours.themeColor)
      ? colours.themeColor.toLowerCase()
      : undefined;
  const first: ColourCandidate[] =
    theme && isBrandColour(theme)
      ? [{ hex: theme, count: counts.get(theme) ?? 0, themeColor: true }]
      : [];

  const rest = [...counts]
    .filter(([hex]) => hex !== theme && isBrandColour(hex))
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
    .map(([hex, count]) => ({ hex, count, themeColor: false }));

  return [...first, ...rest].slice(0, MAX_COLOUR_CANDIDATES);
}

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------

/** Well-known serif families whose names do not say so. */
const SERIF_FAMILIES = new Set([
  "alegreya",
  "arvo",
  "cardo",
  "charter",
  "constantia",
  "cormorant",
  "crimson text",
  "domine",
  "fraunces",
  "gelasio",
  "hoefler text",
  "iowan old style",
  "literata",
  "newsreader",
  "prata",
  "rokkitt",
  "vollkorn",
  "abril fatface",
]);

const SERIF_WORDS =
  /serif|slab|garamond|baskerville|caslon|bodoni|didot|times|georgia|palatino|cambria|antiqua/;

/**
 * Serif or sans-serif for any family name: the listed category for a listed
 * family; else "Sans" in the name; else a serif word ("Serif", "Slab",
 * "Garamond", "Times"...) or a well-known serif; else sans-serif (a neutral
 * sans is the safest guess, as `fontFallbackStack` says). Monospace and
 * handwriting faces have no listed match, so they count as sans-serif.
 */
export function scrapedFontCategory(family: string): FontCategory {
  const listed = findCuratedFont(family);
  if (listed) return listed.category;
  const name = family.trim().replace(/\s+/g, " ").toLowerCase();
  if (/\bsans\b/.test(name)) return "sans-serif";
  if (SERIF_WORDS.test(name) || SERIF_FAMILIES.has(name)) return "serif";
  return "sans-serif";
}

/**
 * What became of the source's font in one role:
 * - `source`: a listed family offered for the role, used as it is.
 * - `nearest`: replaced by the listed family of the best-fitting pairing for
 *   its `category`, because it is not listed (`unlisted`) or not offered for
 *   this role (`role`).
 * - `template`: the source gave no font; the template's is kept.
 */
export type FontMatch =
  | { kind: "source"; source: string; family: string }
  | {
      kind: "nearest";
      why: "unlisted" | "role";
      source: string;
      family: string;
      category: FontCategory;
    }
  | { kind: "template"; source: null; family: string };

export interface FontMatches {
  heading: FontMatch;
  body: FontMatch;
}

interface Wanted {
  source: string;
  /** The listed family, when it can be used in this role as it is. */
  fixed: string | undefined;
  category: FontCategory;
}

function wanted(source: string, role: FontRole): Wanted {
  const listed = findCuratedFont(source);
  return {
    source,
    fixed: listed?.roles.includes(role) ? listed.family : undefined,
    category: scrapedFontCategory(source),
  };
}

const categoryOf = (family: string): FontCategory | undefined =>
  findCuratedFont(family)?.category;

/**
 * The pairing that fits best. Per role that still needs a family, the right
 * category counts 4; per role already settled, a pairing that has that family
 * counts 2 (it was made to go with it); a source with one family for both
 * roles prefers a one-family pairing (1). Ties go to the list order, which
 * puts each mood's default first.
 */
function bestPairing(
  heading: Wanted,
  body: Wanted,
  sameFamily: boolean,
): FontPairing {
  let best = FONT_PAIRINGS[0]!;
  let bestScore = -1;
  for (const pairing of FONT_PAIRINGS) {
    let score = 0;
    for (const [want, family] of [
      [heading, pairing.heading],
      [body, pairing.body],
    ] as const) {
      if (want.fixed === undefined) {
        if (categoryOf(family) === want.category) score += 4;
      } else if (want.fixed === family) {
        score += 2;
      }
    }
    if (sameFamily && pairing.heading === pairing.body) score += 1;
    if (score > bestScore) {
      best = pairing;
      bestScore = score;
    }
  }
  return best;
}

function settle(want: Wanted, family: string): FontMatch {
  if (want.fixed !== undefined) {
    return { kind: "source", source: want.source, family: want.fixed };
  }
  return {
    kind: "nearest",
    why: findCuratedFont(want.source) ? "role" : "unlisted",
    source: want.source,
    family,
    category: want.category,
  };
}

/**
 * The heading and body fonts for what the scraper found (most used first;
 * equal counts keep their order). See the file comment.
 */
export function matchScrapedFonts(
  fonts: readonly ScrapedFont[],
  template: SiteTemplate = DEFAULT_TEMPLATE,
): FontMatches {
  const used = fonts
    .filter((f) => f.family.trim() !== "")
    .map((f, index) => ({ f, index }))
    .sort((a, b) => b.f.count - a.f.count || a.index - b.index)
    .map(({ f }) => f.family);

  const bodySource = used[0];
  if (bodySource === undefined) {
    const { heading, body } = templateTokens(template).fonts;
    return {
      heading: { kind: "template", source: null, family: heading.family },
      body: { kind: "template", source: null, family: body.family },
    };
  }
  const headingSource = used[1] ?? bodySource;
  const heading = wanted(headingSource, "heading");
  const body = wanted(bodySource, "body");
  const pairing = bestPairing(heading, body, headingSource === bodySource);
  return {
    heading: settle(heading, pairing.heading),
    body: settle(body, pairing.body),
  };
}

// ---------------------------------------------------------------------------
// The choice
// ---------------------------------------------------------------------------

const offeredFor = (role: FontRole) =>
  z
    .string()
    .refine(
      (family) =>
        isCuratedFamily(family) &&
        findCuratedFont(family)!.roles.includes(role),
      `Choose a font from the list that is offered for ${role === "heading" ? "headings" : "body text"}`,
    );

/**
 * What the person confirmed: a brand colour (`null` keeps the template's
 * palette) and two listed families, each offered for its role, spelled as
 * listed. Check it where it crosses into the server (P7.10).
 */
export const scrapedStyleChoiceSchema = z.strictObject({
  brandColor: hexColorSchema.nullable(),
  headingFont: offeredFor("heading"),
  bodyFont: offeredFor("body"),
});

export type ScrapedStyleChoice = z.infer<typeof scrapedStyleChoiceSchema>;

export interface ScrapedStyleSuggestion {
  /** What the confirm screen starts with. */
  choice: ScrapedStyleChoice;
  /** The colours offered as the brand's, best first. */
  candidates: ColourCandidate[];
  /** Where each suggested font came from. */
  fonts: FontMatches;
}

/** The suggestion for a scraped site. */
export function suggestScrapedStyle(
  input: ScrapedStyleInput,
  template: SiteTemplate = DEFAULT_TEMPLATE,
): ScrapedStyleSuggestion {
  const candidates = brandColourCandidates(input.colours);
  const fonts = matchScrapedFonts(input.fonts, template);
  return {
    choice: {
      brandColor: candidates[0]?.hex ?? null,
      headingFont: fonts.heading.family,
      bodyFont: fonts.body.family,
    },
    candidates,
    fonts,
  };
}

export interface ScrapedStyleTokens {
  /** The template's tokens with the chosen colours and fonts. */
  tokens: DesignTokens;
  /** The brand colour as chosen and as used, when the checker moved it. */
  adjusted: { from: string; to: string } | null;
  /** The P2.3 check of the palette used (it always passes). */
  contrast: ContrastReport;
}

/**
 * The design tokens for a confirmed choice: the template's tokens, the palette
 * of `brandPalette` (light theme, so no `darkColors`), and the two fonts from
 * Google Fonts. Throws a `ZodError` for a choice the schema refuses.
 */
export function scrapedStyleTokens(
  choice: ScrapedStyleChoice,
  template: SiteTemplate = DEFAULT_TEMPLATE,
): ScrapedStyleTokens {
  const { brandColor, headingFont, bodyFont } =
    scrapedStyleChoiceSchema.parse(choice);
  const { colors, adjusted } = brandPalette(
    { brandColor: brandColor ?? undefined },
    template,
    "light",
  );
  const base = templateTokens(template); // a fresh copy
  delete base.darkColors;
  return {
    tokens: {
      ...base,
      colors,
      fonts: {
        heading: { family: headingFont, source: "google" },
        body: { family: bodyFont, source: "google" },
      },
    },
    adjusted: adjusted.primary ?? null,
    contrast: checkContrast(colors),
  };
}
