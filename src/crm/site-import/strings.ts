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

  /** X.11: said on both import screens before anything is read. */
  legal:
    "We do not import legal pages, such as privacy, terms, cookies and data processing pages. The client supplies that text, so tell them before you start. A site with a contact form normally needs a privacy notice before it is published.",

  accept: "Accept and Generate",
  reset: "Reset to Suggestions",

  /** P7.10: the import screen around the confirm step. */
  address: {
    title: "Which site should we import?",
    intro:
      "Enter the address of the site's home page. We read up to 10 of its pages, then you check its colours and fonts before the AI writes the new site.",
    label: "Site address",
    hint: "Such as https://example.com",
    empty: "Enter the site's address.",
    invalid:
      "Enter a web address that starts with http or https, such as https://example.com.",
    submit: "Read the Site",
  },
  reading: {
    title: "Reading the site",
    status: "Reading the site's pages. This can take up to a minute.",
  },
  readNotesTitle: "Not everything was read",
  importing: {
    title: "Writing the site",
    status:
      "The AI is writing the new site and its pictures are being copied. This can take a few minutes; keep this page open.",
  },
  done: {
    title: "The site is imported",
    body: (version: number) =>
      `It is saved as version ${version}. The AI wrote the text from the old site, so read it through in the editor.`,
    notesTitle: "Check these",
    openEditor: "Open the Editor",
    another: "Import Another Site",
  },
  noResponse: {
    title: "The server did not answer",
    body: "The connection may have dropped, or the import took too long. Nothing may have been saved; look at the company before you try again.",
  },
  tryAgain: "Try Again",
  startAgain: "Start Again",

  /** P7.11: Import Again on a site made from a URL. */
  again: {
    pageTitle: "Import the site again",
    title: (host: string) => `Read ${host} again`,
    intro: (address: string) =>
      `We read the old site at ${address} again, and the AI writes the pages' text from it. The result is saved as a new version; earlier versions stay in the history.`,
    keptTitle: "What stays as it is",
    kept: [
      "The colours, fonts and template.",
      "The pictures, and the sections you hid or added by hand.",
      "The redirects you already have. Old addresses of pages we read get one if they have none.",
      "Legal pages already on this site, such as a privacy notice.",
    ],
    replaced:
      "The pages' text and the menu are written again, so changes made to the text by hand are replaced.",
    submit: "Import Again",
    back: "Back to the Company",
    done: {
      title: "The site is imported again",
      body: (version: number) =>
        `It is saved as version ${version}. Read the new text through in the editor.`,
    },
  },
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
  legal_page: {
    title: "That is a legal page",
    body: "We do not import legal pages: the client supplies that text. Nothing was read. Enter the address of the site's home page instead.",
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
  invalid_request: {
    title: "Something is missing from the request",
    body: "What this page sent could not be checked. Start again from the address; nothing was read or saved.",
  },
  not_signed_in: {
    title: "You are not signed in",
    body: "Importing a site needs a signed-in member of the team. Sign in (in another tab, so this page stays as it is) and try again. Nothing was read or saved.",
  },
  no_company: {
    title: "Create a company first",
    body: "A site belongs to a company, and you have none yet. Create one under Your companies, then try again. Nothing was read or saved.",
  },
  no_company_client: {
    title: "There is no company yet",
    body: "A site belongs to a company, and none has been set up for you. Ask an administrator. Nothing was read or saved.",
  },
  not_allowed: {
    title: "You may not import a site here",
    body: "Importing a site is for administrators and the team on this company. Nothing was read or saved. Ask an administrator.",
  },
  ai_not_set_up: {
    title: "The AI is not set up yet",
    body: "The site would be read but could not be written, so nothing was read. Ask the owner to set up the AI, or start from the questionnaire.",
  },
  limit_month: {
    title: "This month's AI allowance is used up",
    body: "To keep the cost under control, the team can use the AI a limited amount each month. Nothing was saved. The allowance starts again on the first of next month (UTC), or the owner can raise it.",
  },
  limit_day: {
    title: "Today's AI limit is reached",
    body: "To keep the cost under control, the team can ask the AI only so many times a day. Nothing was saved. The count starts again at midnight UTC, or the owner can raise the limit.",
  },
  limit_site: {
    title: "This site was written again too often",
    body: "It has been written several times in the last hour, so the AI is resting for this site. Nothing was saved. Try again in about an hour.",
  },
  busy: {
    title: "This site is already being written",
    body: "Another request for it is still running, perhaps in another tab. Nothing was saved here. Wait for it to finish, then try again.",
  },
  save_failed: {
    title: "The site could not be saved",
    body: "It was read and written, but storing it failed, and the pictures copied for it were removed again. Nothing was saved. Try again.",
  },
  site_not_found: {
    title: "The site was not found",
    body: "It may have been removed, or it belongs to another organisation. Nothing was read or changed.",
  },
  not_url_site: {
    title: "This site was not imported from an address",
    body: "It was made from the questionnaire, so there is no old site to read again. Nothing was changed. Use Write Again on its answers instead.",
  },
  conflict: {
    title: "Someone saved a newer version",
    body: "Nothing was changed, so their work is safe. Load the page again to see the latest version, then import again if you still want to.",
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
  /** X.11. */
  legal: (count: number, list: string) =>
    `${count === 1 ? "One legal page was" : `${count} legal pages were`} not opened or copied: ${list}. The client must supply ${count === 1 ? "that text" : "those texts"}.`,
  /** X.11: legal pages Import Again left as they were. */
  legalKept: (count: number, list: string) =>
    `${count === 1 ? "One legal page was" : `${count} legal pages were`} kept as ${count === 1 ? "it was" : "they were"}: ${list}. Check that the text is the client's own.`,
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
  /** P7.10: pages dropped so the read site fits in one request. */
  tooLong: (count: number) =>
    `${pages(count)} at the end ${count === 1 ? "was" : "were"} left out because the site has too much text to import at once. Add ${count === 1 ? "it" : "them"} in the editor.`,
  /** P7.10: pictures the media import skipped (P7.4). */
  picturesSkipped: (count: number) =>
    `${count === 1 ? "One picture" : `${count} pictures`} could not be copied from the site. Add pictures in the editor.`,
  /** P8.7b: stored redirects removed because their address is a page of the site now. */
  redirectsHidingPages: (count: number) =>
    `${count === 1 ? "One redirect was" : `${count} redirects were`} removed because ${count === 1 ? "its old address is a page" : "their old addresses are pages"} of the site now. Check the redirects in the editor.`,
  /** P7.11: Import Again keeps the site's pictures and copies none. */
  picturesKept:
    "The site's pictures were kept as they were; no pictures were copied again. Change pictures in the editor.",
} as const;

/** The change summary in the history of a site made by an import (P7.10, P7.11). */
export const SUMMARY = {
  imported: (host: string) => `Imported from ${host}`,
  importedAgain: (host: string) => `Imported again from ${host}`,
} as const;
