import { adjustColors } from "./contrast";
import { pairingToFonts, type CuratedFont, type FontRole } from "./fonts";
import { generateDarkPalette, generatePalette } from "./palette";
import {
  resolveFontChoice,
  type FontChoice,
  type QuestionnaireAnswers,
  type Theme,
} from "./questionnaire";
import { templateTokens, type SiteTemplate } from "./templates";
import { createDefaultTokens, type DesignTokens } from "./tokens";

/**
 * Brand style to design tokens (P3.4): the questionnaire's `brand` answers
 * (one colour, a font mood, an optional named font) become the `colors` and
 * `fonts` of `design.tokens`. Everything else in the tokens (type scale,
 * spacing, radius, shadows, buttons, motion) comes from the template (P3.5), or
 * from the defaults when there is none: the questionnaire asks nothing about
 * them, and the editor (P4.5) changes them later. The brand wins over the
 * template for colours and fonts; the template owns the rest. In particular the
 * type scale is never changed here, so a large ratio is never paired with
 * `fluid: false` unless a template does it (a template's tokens are tested).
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
 * rest). With no colour, the template's palette, or the default palette when
 * there is no template. The questionnaire's live feedback calls this too, so
 * what a person is told is what is stored.
 */
export function brandColors(
  brandColor: string | undefined,
  template?: SiteTemplate,
): BrandColors {
  if (brandColor === undefined) {
    return {
      colors: (template ? templateTokens(template) : createDefaultTokens())
        .colors,
      adjusted: null,
    };
  }
  const { colors, adjustments } = adjustColors(generatePalette(brandColor));
  const primary = adjustments.find((a) => a.path.endsWith(".primary"));
  return {
    colors,
    adjusted: primary ? { from: primary.from, to: primary.to } : null,
  };
}

/** The colours a person may choose (P3.12). Each is a 6-digit hex colour. */
export interface ChosenColors {
  brandColor?: string | undefined;
  secondaryColor?: string | undefined;
  backgroundColor?: string | undefined;
  textColor?: string | undefined;
}

/** The colours `brandPalette` can move, because they were the person's choice. */
export type MovableColor = "primary" | "secondary" | "text";

export interface BrandPalette {
  /** The main palette: light, or dark when the theme is `dark`. */
  colors: Colors;
  /** The second palette, only when the theme is `both` (the switch). */
  darkColors?: Colors;
  /** What was moved to pass the contrast checks, by colour, as chosen and as used. */
  adjusted: Partial<Record<MovableColor, { from: string; to: string }>>;
}

const MOVABLE: Record<string, MovableColor> = {
  "design.tokens.colors.primary": "primary",
  "design.tokens.colors.secondary": "secondary",
  "design.tokens.colors.text": "text",
};

/** Put the chosen colours over a base palette, then move what fails the checks. */
function resolvePalette(
  base: Colors,
  chosen: ChosenColors,
): { colors: Colors; adjusted: BrandPalette["adjusted"] } {
  const merged: Colors = {
    ...base,
    ...(chosen.secondaryColor === undefined
      ? {}
      : { secondary: chosen.secondaryColor }),
    ...(chosen.backgroundColor === undefined
      ? {}
      : { background: chosen.backgroundColor }),
    ...(chosen.textColor === undefined ? {} : { text: chosen.textColor }),
  };
  const { colors, adjustments } = adjustColors(merged);
  const adjusted: BrandPalette["adjusted"] = {};
  for (const adjustment of adjustments) {
    const key = MOVABLE[adjustment.path];
    if (key) adjusted[key] = { from: adjustment.from, to: adjustment.to };
  }
  return { colors, adjusted };
}

/**
 * The palette for up to four chosen colours (P3.12), and the theme (P3.13).
 *
 * `light` (the default): start from the primary's generated palette (the
 * template's, or the default one, when there is no primary), put the chosen
 * secondary, background and text over it, then move every colour that fails
 * the contrast checks to the nearest passing shade (`adjustColors`, which
 * moves lightness either way, so a dark background gets light text). The
 * background is never moved: it is the reference. A colour that reads well is
 * used exactly as chosen. Whatever is chosen, the result passes
 * `checkContrast`, because 4.5:1 can be reached on any background by black or
 * by white.
 *
 * `dark`: the same, but from `generateDarkPalette`, so with no colour chosen
 * the whole site is dark. `both`: the light palette from the chosen colours,
 * plus `darkColors`, made from the primary alone (the chosen secondary,
 * background and text belong to the light theme).
 */
export function brandPalette(
  chosen: ChosenColors,
  template?: SiteTemplate,
  theme: Theme = "light",
): BrandPalette {
  const baseColors = (
    template ? templateTokens(template) : createDefaultTokens()
  ).colors;
  const primary = chosen.brandColor ?? baseColors.primary;
  if (theme === "dark") {
    return resolvePalette(generateDarkPalette(primary), chosen);
  }
  const light = resolvePalette(
    chosen.brandColor === undefined
      ? baseColors
      : generatePalette(chosen.brandColor),
    chosen,
  );
  if (theme === "both") {
    return {
      ...light,
      darkColors: resolvePalette(generateDarkPalette(primary), {
        brandColor: chosen.brandColor,
      }).colors,
    };
  }
  return light;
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
  /** The primary, when it was moved (kept for the live feedback of P3.4). */
  adjusted: BrandColors["adjusted"];
  /** Every chosen colour that was moved, by colour (P3.12). */
  adjustedColors: BrandPalette["adjusted"];
  choice: FontChoice;
}

/**
 * The design tokens for the `brand` answers: the template's tokens (the default
 * tokens when there is no template) with the brand's fonts, and the brand's
 * colours when a colour was given (otherwise the template's colours stay). The
 * font mood is always answered, so the brand's fonts always win.
 */
export function brandToTokens(
  brand: QuestionnaireAnswers["brand"],
  template?: SiteTemplate,
): BrandTokens {
  const {
    colors,
    darkColors,
    adjusted: adjustedColors,
  } = brandPalette(brand, template, brand.theme);
  const { fonts, choice } = brandFonts(brand);
  const base = template ? templateTokens(template) : createDefaultTokens();
  return {
    tokens: { ...base, colors, ...(darkColors ? { darkColors } : {}), fonts },
    adjusted: adjustedColors.primary ?? null,
    adjustedColors,
    choice,
  };
}
