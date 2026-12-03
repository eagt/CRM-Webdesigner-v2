import type { FontCategory, FontRole } from "@/spec";
import type { ImportFailureCode } from "./report";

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

/**
 * Why an import failed (P7.7, `importFailure` in `report.ts`): what happened,
 * then what to do. Nothing is saved when an import fails.
 */
export const FAILURE: Record<
  ImportFailureCode,
  { title: string; body: string }
> = {
  invalid_url: {
    title: "That is not an address we can import",
    body: "Enter the address of the site's home page, such as https://example.com. Only http and https addresses work.",
  },
  blocked: {
    title: "The site asks not to be read",
    body: "Its robots.txt file does not allow importers to read this page, so we did not read it. Start from the questionnaire instead, or ask the site's owner to allow it.",
  },
  not_found: {
    title: "That page was not found",
    body: "The site says there is no page at this address. Check the address for typing mistakes and try again.",
  },
  refused: {
    title: "The site would not let us in",
    body: "It needs a login, or it turns away automated readers. Nothing was read. Start from the questionnaire instead.",
  },
  rate_limited: {
    title: "The site asked us to slow down",
    body: "It is getting too many requests just now. Wait a few minutes, then try again.",
  },
  server_error: {
    title: "The site has a problem of its own",
    body: "Its server could not send the page. Try again later; if it keeps happening, the site itself may be down.",
  },
  http_error: {
    title: "The site would not send the page",
    body: "It answered with an error instead of the page. Check the address and try again.",
  },
  not_html: {
    title: "That address is not a web page",
    body: "It leads to a file, such as a PDF or a picture. Enter the address of the site's home page instead.",
  },
  too_large: {
    title: "The page is too large to import",
    body: "We read pages of up to 2 MB. Try the address of another page of the site, or start from the questionnaire.",
  },
  timeout: {
    title: "The site did not answer in time",
    body: "It took longer than 10 seconds to send the page. It may be slow or down just now. Try again later.",
  },
  network: {
    title: "The site could not be reached",
    body: "Check the address for typing mistakes. If it is right, the site may be down, or its name may no longer exist.",
  },
  needs_javascript: {
    title: "The site's text is written by JavaScript",
    body: "Its pages are built in the browser after they load, and the importer does not run JavaScript, so it found almost no text. Start from the questionnaire instead, and copy the text across in the editor.",
  },
  unsafe_address: {
    title: "That address points to a private network",
    body: "The importer reads public websites only. It does not read addresses inside a private network or on our own servers, or a site on an unusual port. Enter the site's public address, such as https://example.com.",
  },
  too_many_redirects: {
    title: "The site kept sending us to other addresses",
    body: "Its address redirected more than 5 times without reaching a page, so we stopped. Open it in a browser to see where it ends up, then enter that address.",
  },
  no_text: {
    title: "The site has no text to import",
    body: "We read its pages but found no headings or paragraphs to write from. Start from the questionnaire instead.",
  },
  ai_failed: {
    title: "The AI could not write the site",
    body: "The site was read, but the text could not be written from it. Nothing was saved. Try again in a few minutes.",
  },
  unknown: {
    title: "The import did not finish",
    body: "Something went wrong and nothing was saved. Try again; if it keeps happening, tell the team.",
  },
};

const pages = (count: number) => (count === 1 ? "One page" : `${count} pages`);

/**
 * Notes after an import that read only part of a site (P7.7, `crawlNotes` and
 * `textNotes` in `report.ts`). `list` is page paths, such as "/admin, /shop".
 */
export const NOTES = {
  pageLimit: (read: number) =>
    `Only the first ${read} pages were read, the most one import reads. Add any other pages in the editor.`,
  timeLimit: (seconds: number, read: number) =>
    `Reading stopped after ${seconds} seconds, the longest one import may take, so only ${read === 1 ? "one page was" : `${read} pages were`} read. Add any other pages in the editor.`,
  robots: (count: number, list: string) =>
    `${pages(count)} ${count === 1 ? "was" : "were"} not read because the site's robots.txt asks importers not to: ${list}.`,
  timedOut: (count: number, list: string) =>
    `${pages(count)} did not answer in time: ${list}.`,
  failed: (count: number, list: string) =>
    `${pages(count)} could not be read: ${list}.`,
  javascriptPages: (count: number, list: string) =>
    `${pages(count)} ${count === 1 ? "seems" : "seem"} to be written by JavaScript, so ${count === 1 ? "its" : "their"} text could not be read: ${list}.`,
  littleText:
    "The site has very little text, so the new site will say little too. Add text in the editor.",
} as const;
