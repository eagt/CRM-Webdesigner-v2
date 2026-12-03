import { adjustShade, CONTRAST_REQUIREMENTS } from "./contrast";
import type { SectionStyle, TextRun } from "./sections";
import type { DesignTokens } from "./tokens";

/**
 * A section's own colours and a word's own colour in both themes (P3.20a), for
 * a site with a dark palette (`design.tokens.darkColors`). Pure.
 *
 * - A section with its own background looks the same in both themes: the
 *   background is kept, and its text and buttons are pinned to what they are
 *   in the light theme (its own, or the site's light ones), which were judged
 *   against that background.
 * - A section on the site background takes the site's dark background in the
 *   dark theme, so its own text and button colours are moved to the nearest
 *   shade that reads on it (`adjustShade`, 4.5:1); a colour that already reads
 *   is kept.
 * - A highlighted word sits on its own highlight: it keeps one colour in both
 *   themes (its own, or its section's text in the light theme). A coloured word
 *   is moved like a section's text, against its section's dark background.
 */

type Colors = DesignTokens["colors"];

/** One colour in the light theme and in the dark theme (lower-case hex). */
export interface ThemedColour {
  light: string;
  dark: string;
}

export interface SectionThemeColours {
  background?: ThemedColour;
  text?: ThemedColour;
  button?: ThemedColour;
}

const AA = CONTRAST_REQUIREMENTS.text;
const same = (hex: string): ThemedColour => ({
  light: hex.toLowerCase(),
  dark: hex.toLowerCase(),
});
const readableOn = (hex: string, background: string): ThemedColour => ({
  light: hex.toLowerCase(),
  dark: adjustShade(hex.toLowerCase(), background, AA).hex,
});

export function sectionThemeColours(
  style: SectionStyle | undefined,
  light: Colors,
  dark: Colors,
): SectionThemeColours {
  if (!style) return {};
  if (style.backgroundColor) {
    return {
      background: same(style.backgroundColor),
      text: same(style.textColor ?? light.text),
      button: same(style.buttonColor ?? light.primary),
    };
  }
  const result: SectionThemeColours = {};
  if (style.textColor)
    result.text = readableOn(style.textColor, dark.background);
  if (style.buttonColor)
    result.button = readableOn(style.buttonColor, dark.background);
  return result;
}

export function runThemeColour(
  run: TextRun,
  style: SectionStyle | undefined,
  light: Colors,
  dark: Colors,
): ThemedColour | undefined {
  if (run.highlight) {
    return same(run.color ?? style?.textColor ?? light.text);
  }
  if (!run.color) return undefined;
  return readableOn(run.color, style?.backgroundColor ?? dark.background);
}
