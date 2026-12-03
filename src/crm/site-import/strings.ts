import type { FontCategory, FontRole } from "@/spec";

/**
 * Every word the site import's confirm step shows (P7.5). Plain words for the
 * person; change them here only. Button labels are in Title Case (CLAUDE.md).
 */

const ROLE_WORDS: Record<FontRole, string> = {
  heading: "headings",
  body: "body text",
};

export const UI = {
  /** The page heading of the import screens. */
  pageTitle: "Import a site",
  title: "Check the colours and fonts",
  intro:
    "We read these from the site you are importing. Change anything that is not right, then generate the site. You can change them again later in the editor.",

  colours: {
    legend: "Brand colour",
    hint: "Used for links, buttons and highlights. The rest of the palette is made from it.",
    theme: "The site's theme colour",
    used: (count: number) =>
      count === 1 ? "Used once on the site" : `Used ${count} times on the site`,
    template: "The template's colours",
    other: "Another colour",
    otherField: "Colour code",
    otherHint: "A 6-digit hex code, such as #1d4ed8.",
    pick: "Pick a colour",
    invalid: "Enter a 6-digit hex code, such as #1d4ed8.",
    none: "We could not read a brand colour from the site, so the template's colours are suggested.",
  },

  palette: {
    heading: "The palette that will be used",
    names: {
      primary: "Brand",
      secondary: "Secondary",
      background: "Background",
      text: "Text",
    },
    ratio: (ratio: number) =>
      `${(Math.floor(ratio * 10) / 10).toFixed(1)}:1 on the background`,
    adjusted: (from: string, to: string) =>
      `${from} is too light to read as links and buttons on this page, so ${to}, the nearest shade that can be read, is used instead.`,
    passes: "Every colour passes the WCAG 2.2 AA contrast checks.",
    waiting: "Enter a colour code to see the palette.",
  },

  fonts: {
    legend: "Fonts",
    heading: "Heading font",
    body: "Body font",
    option: (family: string, category: FontCategory) =>
      `${family} (${category})`,
    source: (family: string) => `The site uses ${family}.`,
    unlisted: (source: string, family: string, category: FontCategory) =>
      `The site uses ${source}, which is not on our font list, so ${family}, a ${category} font like it, is suggested.`,
    role: (source: string, family: string, role: FontRole) =>
      `The site uses ${source} for ${ROLE_WORDS[role]}, which we offer only for ${ROLE_WORDS[role === "heading" ? "body" : "heading"]}, so ${family} is suggested.`,
    template: (family: string) =>
      `We could not read a font from the site, so the template's ${family} is suggested.`,
  },

  accept: "Accept and Generate",
  reset: "Reset to Suggestions",
} as const;
