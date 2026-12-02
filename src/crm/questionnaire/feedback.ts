import {
  brandColors,
  brandFonts,
  brandPalette,
  brandStepSchema,
  contrastRatio,
  contrastWarnings,
  type ChosenColors,
  type Theme,
  generatePalette,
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
  // The same function the stored tokens come from (`brandToTokens`), so what a
  // person is told is what is stored.
  const { adjusted } = brandColors(hex);
  if (!adjusted) return { kind: "ok", message: COLOR_FEEDBACK.ok(hex) };
  const warnings = contrastWarnings(generatePalette(hex));
  // The same shade fixes every warning on the primary; the strictest ratio is
  // the one worth telling a person about.
  const worst = warnings.reduce((a, b) => (b.ratio < a.ratio ? b : a));
  const suggestion = adjusted.to;
  return {
    kind: "adjusted",
    suggestion,
    message: COLOR_FEEDBACK.adjusted(hex, shown(worst.ratio), suggestion),
  };
}

export type ColorKey =
  "brandColor" | "secondaryColor" | "backgroundColor" | "textColor";

/**
 * Feedback on the four colours together (P3.12), from the same function the
 * stored tokens come from (`brandPalette`). A colour is judged against the
 * background that will be used: the chosen one, or the one made for the
 * primary. With only a primary it says exactly what `colorFeedback` says.
 */
export function colorsFeedback(
  input: Record<ColorKey, string>,
  theme: Theme = "light",
): Record<ColorKey, ColorFeedback> {
  const keys: ColorKey[] = [
    "brandColor",
    "secondaryColor",
    "backgroundColor",
    "textColor",
  ];
  const result = {} as Record<ColorKey, ColorFeedback>;
  const chosen: ChosenColors = {};
  for (const key of keys) {
    const value = input[key].trim();
    if (value === "") {
      result[key] = { kind: "empty" };
    } else if (!brandStepSchema.shape[key].safeParse(value).success) {
      result[key] = { kind: "invalid" };
    } else {
      chosen[key] = value.toLowerCase();
    }
  }
  // With `both` the chosen colours belong to the light theme (see `brandPalette`).
  const { colors, adjusted } = brandPalette(
    chosen,
    undefined,
    theme === "dark" ? "dark" : "light",
  );
  const onlyPrimary =
    theme !== "dark" &&
    chosen.secondaryColor === undefined &&
    chosen.backgroundColor === undefined &&
    chosen.textColor === undefined;
  const judge = (
    key: ColorKey,
    moved: { from: string; to: string } | undefined,
    ok: (hex: string) => string,
  ): ColorFeedback => {
    const hex = chosen[key];
    if (hex === undefined) return result[key] ?? { kind: "empty" };
    if (!moved) return { kind: "ok", message: ok(hex) };
    return {
      kind: "adjusted",
      suggestion: moved.to,
      message: COLOR_FEEDBACK.adjustedHere(
        hex,
        shown(contrastRatio(hex, colors.background)),
        moved.to,
      ),
    };
  };
  if (chosen.brandColor !== undefined) {
    result.brandColor = onlyPrimary
      ? colorFeedback(chosen.brandColor)
      : judge("brandColor", adjusted.primary, COLOR_FEEDBACK.ok);
  }
  if (chosen.secondaryColor !== undefined) {
    result.secondaryColor = judge(
      "secondaryColor",
      adjusted.secondary,
      COLOR_FEEDBACK.okSecondary,
    );
  }
  if (chosen.backgroundColor !== undefined) {
    result.backgroundColor = judge(
      "backgroundColor",
      undefined,
      COLOR_FEEDBACK.okBackground,
    );
  }
  if (chosen.textColor !== undefined) {
    result.textColor = judge("textColor", adjusted.text, COLOR_FEEDBACK.okText);
  }
  return result;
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
  const { fonts, choice } = brandFonts(brand);
  const { heading, body } = choice.fallback;
  switch (choice.kind) {
    case "none":
      return { kind: "none", message: FONT_FEEDBACK.none(heading, body) };
    case "curated": {
      const { family } = choice.font;
      const usedFor =
        fonts.heading.family === family && fonts.body.family === family
          ? "headings and text"
          : fonts.heading.family === family
            ? "headings"
            : "text";
      const other = usedFor === "headings" ? body : heading;
      return {
        kind: "curated",
        message:
          (choice.suitsMood
            ? FONT_FEEDBACK.curated(family, usedFor)
            : FONT_FEEDBACK.curatedOffMood(
                family,
                MOOD_LABELS[brand.fontMood].label.toLowerCase(),
                usedFor,
              )) +
          (usedFor === "headings and text"
            ? ""
            : FONT_FEEDBACK.curatedOther(other)),
      };
    }
    case "unlisted":
      return {
        kind: "unlisted",
        message: FONT_FEEDBACK.unlisted(choice.name, heading, body),
      };
  }
}
