import type { DesignTokens } from "./tokens";

/**
 * The curated font list (brief section 6, P2.5): Google Fonts families that are
 * known to work, tagged by mood and arranged in heading/body pairings.
 *
 * Pure data and small pure helpers: no React, no network, no clock. The editor
 * (P4.5), the questionnaire mapping (P3.4: font mood, optional named font), the
 * AI mapping (`src/ai`), the renderer and the export all read it from here.
 *
 * **The schema does not use this list.** `design.tokens.fonts` accepts any
 * well-formed family name (see `fontFamilySchema` in `tokens.ts`), because an
 * uploaded font (`source: "upload"`) has a name of its own and tightening the
 * schema would invalidate stored specs. What is checked against the list is
 * the one thing that must never be free text: the address a visitor's browser
 * is sent to (`googleFontsCssUrl`). Whatever builds a spec from outside input
 * (questionnaire, scraper, AI) should call `findCuratedFont` and offer the
 * closest listed family, and `uncuratedGoogleFonts` tells you when a spec holds
 * a `google` font that is not listed.
 *
 * **Licence.** Every family below sits in the `ofl/` folder of the official
 * `google/fonts` repository (checked 2026-11-26 against each family's
 * `METADATA.pb`: licence, category, weight range), so they are all under the
 * SIL Open Font License 1.1. The OFL allows using the fonts on websites and in
 * commercial work, and bundling them in a delivered site; the fonts must not be
 * sold on their own, and the licence text and copyright notice go with the
 * files. A family under another licence (Apache, Ubuntu Font Licence) is not
 * added without changing `CURATED_FONT_LICENSE` and the export's licence notes.
 *
 * Adding a family is additive. Removing or renaming one can leave a stored spec
 * pointing at a font the list no longer knows; that is not invalid (the schema
 * does not use the list), but the site loses its web font, so avoid it.
 */

/** The mood tags of the questionnaire step "Brand style" (brief section 6). */
export const FONT_MOODS = ["modern", "classic", "playful"] as const;
export type FontMood = (typeof FONT_MOODS)[number];

/** What a family is used for in a pairing: the headings, the running text, or both. */
export const FONT_ROLES = ["heading", "body"] as const;
export type FontRole = (typeof FONT_ROLES)[number];

/**
 * The shape of the family, which decides the fallback stack while the web font
 * loads or if it never does. Only two are needed: every listed family is sans
 * or serif (no handwriting, no monospace).
 */
export const FONT_CATEGORIES = ["sans-serif", "serif"] as const;
export type FontCategory = (typeof FONT_CATEGORIES)[number];

/** The licence of every listed family (see the file comment). */
export const CURATED_FONT_LICENSE = "OFL-1.1";

export type CuratedFont = {
  /** The family name exactly as Google Fonts spells it. Passes the schema's family rule. */
  readonly family: string;
  readonly category: FontCategory;
  /**
   * Moods the family suits, at least one. A family may carry more than one
   * (Poppins is both modern and playful) so that a questionnaire answer can
   * match widely; a pairing needs both of its families to carry its mood.
   */
  readonly moods: readonly [FontMood, ...FontMood[]];
  /** Where it works well: headings only (display-like faces), body only, or both. */
  readonly roles: readonly [FontRole, ...FontRole[]];
  /**
   * The weights the address asks for: 400 (text) and 700 (bold), or 400 alone
   * for a family with no bold. Both are inside every listed family's range.
   * Italics are not requested; sections do not rely on them.
   */
  readonly weights: readonly [400, 700] | readonly [400];
};

const BOTH = ["heading", "body"] as const;
const REGULAR_AND_BOLD = [400, 700] as const;

const font = (
  family: string,
  category: FontCategory,
  moods: CuratedFont["moods"],
  roles: CuratedFont["roles"],
  weights: CuratedFont["weights"] = REGULAR_AND_BOLD,
): CuratedFont => Object.freeze({ family, category, moods, roles, weights });

/**
 * The list, in a fixed order: grouped by the first mood each family carries
 * (modern, classic, playful). 31 families.
 */
export const CURATED_FONTS: readonly CuratedFont[] = Object.freeze([
  // Modern
  font("Inter", "sans-serif", ["modern"], BOTH),
  font("DM Sans", "sans-serif", ["modern"], BOTH),
  font("Manrope", "sans-serif", ["modern"], BOTH),
  font("Plus Jakarta Sans", "sans-serif", ["modern"], BOTH),
  font("Outfit", "sans-serif", ["modern"], ["heading"]),
  font("Work Sans", "sans-serif", ["modern"], BOTH),
  font("Figtree", "sans-serif", ["modern", "playful"], BOTH),
  font("Space Grotesk", "sans-serif", ["modern"], ["heading"]),
  font("Sora", "sans-serif", ["modern"], ["heading"]),
  font("Public Sans", "sans-serif", ["modern"], ["body"]),
  font("Source Sans 3", "sans-serif", ["modern", "classic"], ["body"]),
  font("IBM Plex Sans", "sans-serif", ["modern"], BOTH),
  // Classic
  font("Playfair Display", "serif", ["classic"], ["heading"]),
  font("Lora", "serif", ["classic"], BOTH),
  font("Merriweather", "serif", ["classic"], BOTH),
  font("Libre Baskerville", "serif", ["classic"], BOTH),
  font("Cormorant Garamond", "serif", ["classic"], ["heading"]),
  font("EB Garamond", "serif", ["classic"], BOTH),
  font("Source Serif 4", "serif", ["classic"], BOTH),
  font("Crimson Pro", "serif", ["classic"], ["body"]),
  font("Spectral", "serif", ["classic"], BOTH),
  font("Bitter", "serif", ["classic", "modern"], BOTH),
  font("DM Serif Display", "serif", ["classic"], ["heading"], [400]),
  font("Libre Franklin", "sans-serif", ["classic"], BOTH),
  font("Lato", "sans-serif", ["classic", "modern"], ["body"]),
  // Playful
  font("Fredoka", "sans-serif", ["playful"], ["heading"]),
  font("Baloo 2", "sans-serif", ["playful"], ["heading"]),
  font("Nunito", "sans-serif", ["playful"], BOTH),
  font("Quicksand", "sans-serif", ["playful"], BOTH),
  font("Poppins", "sans-serif", ["playful", "modern"], BOTH),
  font("Comfortaa", "sans-serif", ["playful"], ["heading"]),
  font("Mulish", "sans-serif", ["playful", "modern"], ["body"]),
]);

export type FontPairing = {
  /** Stable id, kept across releases so a stored choice can refer to it. */
  readonly id: string;
  readonly mood: FontMood;
  readonly heading: string;
  readonly body: string;
};

const pairing = (mood: FontMood, heading: string, body: string): FontPairing =>
  Object.freeze({
    id: `${mood}-${heading}-${body}`.toLowerCase().replace(/ /g, "-"),
    mood,
    heading,
    body,
  });

/**
 * Heading and body pairings, five or six per mood. Each names a heading family
 * that works as a heading and a body family that works as running text, and
 * both carry the pairing's mood (all tested). The first pairing of a mood is
 * the one to offer by default.
 */
export const FONT_PAIRINGS: readonly FontPairing[] = Object.freeze([
  pairing("modern", "Inter", "Inter"),
  pairing("modern", "Space Grotesk", "Inter"),
  pairing("modern", "Sora", "Public Sans"),
  pairing("modern", "Outfit", "Work Sans"),
  pairing("modern", "Manrope", "Source Sans 3"),
  pairing("classic", "Playfair Display", "Source Sans 3"),
  pairing("classic", "Playfair Display", "Lato"),
  pairing("classic", "DM Serif Display", "Libre Franklin"),
  pairing("classic", "Libre Baskerville", "Source Sans 3"),
  pairing("classic", "Cormorant Garamond", "Lato"),
  pairing("classic", "EB Garamond", "EB Garamond"),
  pairing("classic", "Spectral", "Libre Franklin"),
  pairing("playful", "Fredoka", "Nunito"),
  pairing("playful", "Baloo 2", "Nunito"),
  pairing("playful", "Comfortaa", "Mulish"),
  pairing("playful", "Fredoka", "Quicksand"),
  pairing("playful", "Poppins", "Mulish"),
]);

// ---------------------------------------------------------------------------
// Lookup
// ---------------------------------------------------------------------------

const byFamily = new Map(CURATED_FONTS.map((f) => [f.family, f]));
const byNormalised = new Map(
  CURATED_FONTS.map((f) => [normalise(f.family), f]),
);

function normalise(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * The listed family for a name a person typed, ignoring case and extra
 * spaces (`"  playfair   display"` finds `Playfair Display`), or `undefined`.
 * For the questionnaire's optional named font and for the AI mapping; the
 * result's `family` is the canonical spelling to store.
 */
export function findCuratedFont(name: string): CuratedFont | undefined {
  return byNormalised.get(normalise(name));
}

/** Whether `family` is exactly (same case) a listed family name. */
export function isCuratedFamily(family: string): boolean {
  return byFamily.has(family);
}

/** The listed families that carry a mood, optionally only those that work in a role, in list order. */
export function curatedFontsByMood(
  mood: FontMood,
  role?: FontRole,
): CuratedFont[] {
  return CURATED_FONTS.filter(
    (f) =>
      f.moods.includes(mood) && (role === undefined || f.roles.includes(role)),
  );
}

/** The pairings of a mood, in list order (the first is the default). */
export function fontPairingsByMood(mood: FontMood): FontPairing[] {
  return FONT_PAIRINGS.filter((p) => p.mood === mood);
}

/** The `fonts` token block for a pairing (both from Google Fonts). */
export function pairingToFonts(p: FontPairing): DesignTokens["fonts"] {
  return {
    heading: { family: p.heading, source: "google" },
    body: { family: p.body, source: "google" },
  };
}

// ---------------------------------------------------------------------------
// Fallback stacks
// ---------------------------------------------------------------------------

/**
 * The fonts after the chosen family, by category: the system UI font for sans
 * serif families, Georgia for serif ones. Constants, so nothing a spec holds
 * can reach a stylesheet through them.
 */
export const FONT_FALLBACKS = {
  "sans-serif": "system-ui, sans-serif",
  serif: 'Georgia, "Times New Roman", serif',
} as const satisfies Record<FontCategory, string>;

/**
 * The fallback stack for a font token. A listed Google family gets the stack
 * of its category; an uploaded font, or a Google family that is not listed,
 * gets the sans-serif one (the schema holds no category for them, and a
 * neutral sans is the safest guess).
 */
export function fontFallbackStack(font: {
  family: string;
  source: "google" | "upload";
}): string {
  const listed =
    font.source === "google" ? byFamily.get(font.family) : undefined;
  return FONT_FALLBACKS[listed?.category ?? "sans-serif"];
}

// ---------------------------------------------------------------------------
// Request address
// ---------------------------------------------------------------------------

/** One font choice: a family and where it comes from. */
export type FontSlot = DesignTokens["fonts"]["heading"];

/** The Google Fonts CSS API (v2) endpoint. */
export const GOOGLE_FONTS_CSS_ENDPOINT = "https://fonts.googleapis.com/css2";

/** Google families a spec uses that are not in the curated list, in token order, without repeats. */
export function uncuratedGoogleFonts(
  fonts: DesignTokens["fonts"],
  /** More fonts a page uses, such as those chosen by single sections (P3.16). */
  extra: readonly FontSlot[] = [],
): string[] {
  const out: string[] = [];
  for (const slot of [fonts.heading, fonts.body, ...extra]) {
    if (
      slot.source === "google" &&
      !byFamily.has(slot.family) &&
      !out.includes(slot.family)
    ) {
      out.push(slot.family);
    }
  }
  return out;
}

/**
 * The Google Fonts CSS API address that loads the `google` fonts of a token
 * block, or `null` when neither font is a Google font (uploads need no request).
 *
 * Built only from the curated list: the family and weights written are the
 * list's own canonical strings, never the spec's text, and a family that is
 * not listed makes the call throw a `RangeError` (so a hostile name, or a font
 * the list does not know, can never reach a request address). Check
 * `uncuratedGoogleFonts` first to avoid the throw.
 *
 * Deterministic: heading family first, then body; the same family used twice is
 * requested once, with the weights of both; spaces are `+`; weights are sorted
 * numerically and joined with `;` (`family=Inter:wght@400;700`); `display=swap`
 * so text shows in the fallback font until the web font arrives. For example
 * `https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700&family=Inter:wght@400;700&display=swap`.
 * The grammar is the CSS API v2 page of Google Fonts' developer documentation.
 */
export function googleFontsCssUrl(
  fonts: DesignTokens["fonts"],
  extra: readonly FontSlot[] = [],
): string | null {
  const wanted = new Map<string, Set<number>>();
  for (const slot of [fonts.heading, fonts.body, ...extra]) {
    if (slot.source !== "google") continue;
    const listed = byFamily.get(slot.family);
    if (!listed) {
      throw new RangeError(
        `Font "${slot.family}" is not in the curated font list, so no font address is built for it`,
      );
    }
    const weights = wanted.get(listed.family) ?? new Set<number>();
    for (const w of listed.weights) weights.add(w);
    wanted.set(listed.family, weights);
  }
  if (wanted.size === 0) return null;

  const params = [...wanted].map(([family, weights]) => {
    const name = family.replace(/ /g, "+");
    const list = [...weights].sort((a, b) => a - b).join(";");
    return `family=${name}:wght@${list}`;
  });
  return `${GOOGLE_FONTS_CSS_ENDPOINT}?${params.join("&")}&display=swap`;
}
