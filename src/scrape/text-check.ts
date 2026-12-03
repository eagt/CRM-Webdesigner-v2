import { normaliseSourceUrl } from "@/spec";
import { parse } from "parse5";
import { assertSafeUrl } from "./address";
import type { ExtractedPage, SiteExtract } from "./extract";
import { walk, type Node } from "./parse";
import { ScrapeError, type ScrapedPage } from "./types";

/**
 * Is there text to import? (P7.7)
 *
 * The scraper reads the HTML a server sends and runs nothing (P7.1). A page
 * whose text a script writes after it loads (a single-page app, many site
 * builders) comes back as a menu, a footer and an empty box. Sent to the AI,
 * that would give a site invented from a cookie notice, so it is caught here,
 * before any AI call.
 *
 * - The text counted is the content the mapping reads: the headings and
 *   paragraphs of the page's blocks (`extractStructure`), without the header,
 *   menu, footer and `<noscript>`. It is counted in letters and digits, not
 *   words, so a language written without spaces is not taken for empty.
 * - A page with less than `MIN_CONTENT_CHARACTERS` is short. A short page
 *   that carries a script is taken to be written by JavaScript; a short page
 *   with no script is just short (a "coming soon" page).
 * - The site is `ok` when any page read has enough text: the others are
 *   listed so the person knows what was left out. When none has, the site
 *   needs JavaScript if any page carries a script, and is `little-text` if
 *   none does (the import goes on and the person is told).
 */

/** Letters and digits of content below which a page counts as nearly empty (about 25 English words). */
export const MIN_CONTENT_CHARACTERS = 120;

export type TextStatus = "ok" | "little-text" | "needs-javascript";

export interface PageTextCheck {
  url: string;
  status: TextStatus;
  /** Letters and digits in the page's headings and paragraphs. */
  characters: number;
  /** The page carries a script that runs (not data or a template). */
  scripts: boolean;
}

export interface SiteTextCheck {
  status: TextStatus;
  /** Every page read, in crawl order. */
  pages: PageTextCheck[];
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/gu;

/** Letters and digits in the headings and paragraphs of a page's blocks. */
export function contentCharacters(page: ExtractedPage): number {
  let count = 0;
  for (const block of page.blocks) {
    for (const text of [block.heading, ...block.paragraphs]) {
      count += text.match(LETTER_OR_DIGIT)?.length ?? 0;
    }
  }
  return count;
}

/** `type` values of scripts that run; anything else (JSON, a template) is data. */
const RUNS =
  /^(|module|text\/javascript|application\/javascript|text\/ecmascript|application\/ecmascript)$/i;

function attr(node: Node, name: string): string | undefined {
  return node.attrs?.find((a) => a.name === name)?.value;
}

/** True when the HTML carries a script that runs: one with `src`, or inline code. */
export function hasScripts(html: string): boolean {
  for (const node of walk(parse(html) as unknown as Node)) {
    if (node.nodeName !== "script") continue;
    const type = (attr(node, "type") ?? "").trim();
    if (!RUNS.test(type)) continue;
    if (attr(node, "src")?.trim()) return true;
    const code = (node.childNodes ?? [])
      .map((child) => child.value ?? "")
      .join("");
    if (code.trim()) return true;
  }
  return false;
}

function pageStatus(characters: number, scripts: boolean): TextStatus {
  if (characters >= MIN_CONTENT_CHARACTERS) return "ok";
  return scripts ? "needs-javascript" : "little-text";
}

/**
 * Checks each page read and the site as a whole. `site` must be
 * `extractSite(pages, …)` of the same pages (paired by position).
 */
export function checkSiteText(
  pages: readonly ScrapedPage[],
  site: SiteExtract,
): SiteTextCheck {
  if (site.pages.length !== pages.length) {
    throw new Error("checkSiteText: the extract is not of these pages.");
  }
  const checked = pages.map((page, index): PageTextCheck => {
    const characters = contentCharacters(site.pages[index]!);
    const scripts = hasScripts(page.html);
    return {
      url: page.url,
      status: pageStatus(characters, scripts),
      characters,
      scripts,
    };
  });
  let status: TextStatus;
  if (checked.some((p) => p.status === "ok")) status = "ok";
  else if (checked.some((p) => p.scripts)) status = "needs-javascript";
  else status = "little-text";
  return { status, pages: checked };
}

/**
 * Stops the import of a site whose text is written by JavaScript, with a
 * `ScrapeError` of kind `needs-javascript` (on the first page read). Call it
 * after the crawl and before the AI. A site with little text goes on.
 */
export function requireReadableText(check: SiteTextCheck): void {
  if (check.status !== "needs-javascript") return;
  throw new ScrapeError(
    "needs-javascript",
    check.pages[0]?.url ?? "",
    "The site's text is written by JavaScript, which the importer does not run.",
  );
}

/**
 * The address the crawl starts from, from what the person typed
 * (`normaliseSourceUrl`), or a `ScrapeError`: `invalid-url` when it is not a
 * web address, `unsafe-address` when it points inside a private network or at
 * a port other than 80 and 443 (P7.8, `assertSafeUrl`; names are resolved and
 * checked when each request is made). Store its `href` as `source.sourceUrl`.
 */
export function importAddress(raw: string): URL {
  const href = normaliseSourceUrl(raw);
  if (!href) {
    throw new ScrapeError(
      "invalid-url",
      raw,
      "Not a web address that can be imported.",
    );
  }
  const url = new URL(href);
  assertSafeUrl(url);
  return url;
}
