import {
  adjustColors,
  checkContrast,
  contrastWarnings,
  generatePalette,
  brandStepSchema,
  resolveFontChoice,
  type FontMood,
} from "@/spec";
import { COLOR_FEEDBACK, FONT_FEEDBACK, MOOD_LABELS } from "./strings";

/**
 * Live feedback on the Brand style step. Pure: the same input gives the same
 * answer, and nothing here changes what is stored (P3.4 does the mapping).
 */

export type ColorFeedback =
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "ok"; message: string }
  | { kind: "adjusted"; message: string; suggestion: string };

/** Floor to two decimals, so a failing ratio never reads as the ratio it needs. */
function shown(ratio: number): string {
  return (Math.floor(ratio * 100) / 100).toFixed(2);
}

/**
 * What the brand colour does on a page: the palette made from it is checked
 * (`generatePalette`, then the WCAG checks of `@/spec`). A colour too light to
 * read as a link or a button is reported with the shade P3.4 will use.
 */
export function colorFeedback(input: string): ColorFeedback {
  const value = input.trim();
  if (value === "") return { kind: "empty" };
  if (!brandStepSchema.shape.brandColor.safeParse(value).success)
    return { kind: "invalid" };
  const hex = value.toLowerCase();
  const palette = generatePalette(hex);
  if (checkContrast(palette).passes) {
    return { kind: "ok", message: COLOR_FEEDBACK.ok(hex) };
  }
  const warnings = contrastWarnings(palette);
  // The same shade fixes every warning on the primary; the strictest ratio is
  // the one worth telling a person about.
  const worst = warnings.reduce((a, b) => (b.ratio < a.ratio ? b : a));
  const suggestion = adjustColors(palette).colors.primary;
  return {
    kind: "adjusted",
    suggestion,
    message: COLOR_FEEDBACK.adjusted(hex, shown(worst.ratio), suggestion),
  };
}

export type FontFeedback = {
  kind: "none" | "curated" | "unlisted";
  message: string;
};

/** The sentence under the font fields: what we will use, and a note when the typed name is not on our list. */
export function fontFeedback(brand: {
  fontMood: FontMood;
  fontName?: string;
}): FontFeedback {
  const choice = resolveFontChoice(brand);
  const { heading, body } = choice.fallback;
  switch (choice.kind) {
    case "none":
      return { kind: "none", message: FONT_FEEDBACK.none(heading, body) };
    case "curated":
      return {
        kind: "curated",
        message: choice.suitsMood
          ? FONT_FEEDBACK.curated(choice.font.family)
          : FONT_FEEDBACK.curatedOffMood(
              choice.font.family,
              MOOD_LABELS[brand.fontMood].label.toLowerCase(),
            ),
      };
    case "unlisted":
      return {
        kind: "unlisted",
        message: FONT_FEEDBACK.unlisted(choice.name, heading, body),
      };
  }
}
