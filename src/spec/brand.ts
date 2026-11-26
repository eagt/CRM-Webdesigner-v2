import { adjustColors } from "./contrast";
import { pairingToFonts, type CuratedFont, type FontRole } from "./fonts";
import { generatePalette } from "./palette";
import {
  resolveFontChoice,
  type FontChoice,
  type QuestionnaireAnswers,
} from "./questionnaire";
import { createDefaultTokens, type DesignTokens } from "./tokens";

/**
 * Brand style to design tokens (P3.4): the questionnaire's `brand` answers
 * (one colour, a font mood, an optional named font) become the `colors` and
 * `fonts` of `design.tokens`. Everything else in the tokens (type scale,
 * spacing, radius, shadows, buttons, motion) stays at the defaults: the
 * questionnaire asks nothing about them, and a template (P3.5) or the editor
 * (P4.5) owns them. In particular the type scale is never changed here, so a
 * large ratio is never paired with `fluid: false`.
 *
 * Pure and deterministic. The result always passes `tokensSchema`, every
 * colour pair passes the AA checks (`checkContrast`), and every font is on the
 * curated list, so the renderer can build its Google Fonts address.
 */

type Colors = DesignTokens["colors"];
type Fonts = DesignTokens["fonts"];

export interface BrandColors {
  colors: Colors;
  /**
   * The brand colour as chosen and as used, when the checker had to change it
   * (a colour too light to read as a link or a button). `null` when it was
   * used as chosen, or when no colour was given.
   */
  adjusted: { from: string; to: string } | null;
}

/**
 * The palette for a brand colour: `generatePalette`, then `adjustColors` (the
 * only colour that can fail is the primary; the generator guarantees the
 * rest). With no colour, the default palette. The questionnaire's live
 * feedback calls this too, so what a person is told is what is stored.
 */
export function brandColors(brandColor: string | undefined): BrandColors {
  if (brandColor === undefined) {
    return { colors: createDefaultTokens().colors, adjusted: null };
  }
  const { colors, adjustments } = adjustColors(generatePalette(brandColor));
  const primary = adjustments.find((a) => a.path.endsWith(".primary"));
  return {
    colors,
    adjusted: primary ? { from: primary.from, to: primary.to } : null,
  };
}

/** Whether a listed font can be set in `role` (it is offered for it). */
const fits = (font: CuratedFont, role: FontRole) => font.roles.includes(role);

export interface BrandFonts {
  fonts: Fonts;
  /** What was decided about the typed font, for the UI's message. */
  choice: FontChoice;
}

/**
 * The fonts for a mood and an optional typed name.
 *
 * - No name, or a name that is not on the curated list: the mood's default
 *   pairing. An unlisted name is never used (only listed families are loaded),
 *   and the UI tells the person (`choice.kind === "unlisted"`).
 * - A listed name is used for the roles it suits: both headings and text when
 *   it suits both (one family, a coherent look); only the one it suits
 *   otherwise, with the other role from the mood's default pairing. A listed
 *   font that is off-mood is still used: the person asked for it.
 */
export function brandFonts(brand: {
  fontMood: QuestionnaireAnswers["brand"]["fontMood"];
  fontName?: string | undefined;
}): BrandFonts {
  const choice = resolveFontChoice(brand);
  const pairing = pairingToFonts(choice.fallback);
  if (choice.kind !== "curated") return { fonts: pairing, choice };

  const named = { family: choice.font.family, source: "google" } as const;
  return {
    fonts: {
      heading: fits(choice.font, "heading") ? named : pairing.heading,
      body: fits(choice.font, "body") ? named : pairing.body,
    },
    choice,
  };
}

export interface BrandTokens {
  tokens: DesignTokens;
  adjusted: BrandColors["adjusted"];
  choice: FontChoice;
}

/** The design tokens for the `brand` answers: default tokens with the brand's colours and fonts. */
export function brandToTokens(
  brand: QuestionnaireAnswers["brand"],
): BrandTokens {
  const { colors, adjusted } = brandColors(brand.brandColor);
  const { fonts, choice } = brandFonts(brand);
  return {
    tokens: { ...createDefaultTokens(), colors, fonts },
    adjusted,
    choice,
  };
}
