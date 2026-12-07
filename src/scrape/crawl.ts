import { assertSafeUrl } from "./address";
import { httpUrl } from "./fetch-scraper";
import { isLegalPage } from "./legal";
import type { Robots } from "./robots";
import { ScrapeError, type ScrapedPage, type Scraper } from "./types";

/**
 * Reading a site (P7.1): from the address given, the pages of the same site
 * that its links reach, each once, breadth first, until a limit is met. Only
 * pages: links to files (PDF, pictures, archives) are not followed. The first
 * page must be readable and allowed; a later page that fails is listed and
 * skipped.
 *
 * The site is the origin the first page LANDS on (P7.9): when the address
 * given redirects (`http://` to `https://`, `example.com` to `www.`, or to
 * another site), the rest of the crawl keeps to that final origin and its
 * robots.txt, which must also allow the page landed on. Still one origin:
 * links back to the address given are on another origin and are not
 * followed. A page whose final address was already read is not kept twice.
 *
 * Legal pages (X.11, `isLegalPage`: by address or link text) are never
 * requested, do not count towards the page limit, and are listed as skipped
 * with the reason `legal`, files among them. A start address that is one is
 * refused (`legal-page`).
 */

export interface CrawlOptions {
  scraper: Scraper;
  /** The robots.txt rules of an origin (`fetchRobots`). */
  robots: (origin: string) => Promise<Robots>;
  /** Most pages read. */
  maxPages?: number;
  /** Most time spent, in ms, checked before each page. */
  timeBudgetMs?: number;
  /** For tests. */
  now?: () => number;
}

export interface SkippedPage {
  url: string;
  reason: "robots" | "error" | "legal";
  error?: ScrapeError;
}

export interface CrawlResult {
  pages: ScrapedPage[];
  skipped: SkippedPage[];
  /** Which limit ended the reading, or `null` when the site ran out of pages. */
  stoppedBy: "pages" | "time" | null;
}

export const DEFAULT_MAX_PAGES = 10;
export const DEFAULT_TIME_BUDGET_MS = 60_000;

/** Endings of addresses that are files, not pages. */
const FILE =
  /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|mp4|webm|mov|mp3|wav|ogg|zip|gz|rar|7z|docx?|xlsx?|pptx?|csv|json|xml|txt|css|js)$/i;

/** One key per page: no `#…`, no trailing slash except the root. */
function key(url: string): string {
  const parsed = new URL(url);
  parsed.hash = "";
  if (parsed.pathname.length > 1) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  }
  return parsed.href;
}

export async function crawlSite(
  start: string,
  options: CrawlOptions,
): Promise<CrawlResult> {
  const first = httpUrl(start);
  // P7.8: the scraper and robots.txt check every request; refusing here too
  // means nothing at all is asked of an unsafe start.
  assertSafeUrl(first);
  if (isLegalPage(first.href)) {
    throw new ScrapeError("legal-page", first.href, "This is a legal page.");
  }
  let origin = first.origin;
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const budget = options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS;
  const now = options.now ?? Date.now;
  const began = now();
  let robots = await options.robots(origin);

  const pages: ScrapedPage[] = [];
  const skipped: SkippedPage[] = [];
  const queue = [first.href];
  const seen = new Set([key(first.href)]);
  /** The final addresses of the pages kept. */
  const read = new Set<string>();
  let stoppedBy: CrawlResult["stoppedBy"] = null;
  /** Keys of the legal pages found. */
  const legal = new Set<string>();
  const leave = (id: string, url: string) => {
    if (legal.has(id)) return;
    legal.add(id);
    skipped.push({ url, reason: "legal" });
  };

  while (queue.length > 0) {
    if (pages.length >= maxPages) {
      stoppedBy = "pages";
      break;
    }
    if (pages.length > 0 && now() - began >= budget) {
      stoppedBy = "time";
      break;
    }
    const url = queue.shift()!;
    const isFirst = pages.length === 0 && skipped.length === 0;
    if (!robots.isAllowed(url)) {
      if (isFirst) {
        throw new ScrapeError(
          "blocked",
          url,
          "The site's robots.txt does not allow this page to be read.",
        );
      }
      skipped.push({ url, reason: "robots" });
      continue;
    }
    let page: ScrapedPage;
    try {
      page = await options.scraper.scrape(url);
    } catch (error) {
      if (isFirst) throw error;
      if (error instanceof ScrapeError && error.kind === "legal-page") {
        leave(key(url), url);
        continue;
      }
      skipped.push({
        url,
        reason: "error",
        ...(error instanceof ScrapeError ? { error } : {}),
      });
      continue;
    }
    if (isFirst) {
      // P7.9: the site is where the first page landed.
      const landed = new URL(page.url);
      if (landed.origin !== origin) {
        origin = landed.origin;
        robots = await options.robots(origin);
      }
      if (!robots.isAllowed(page.url)) {
        throw new ScrapeError(
          "blocked",
          page.url,
          "The site's robots.txt does not allow this page to be read.",
        );
      }
    }
    const landedKey = key(page.url);
    if (read.has(landedKey)) continue;
    read.add(landedKey);
    seen.add(landedKey);
    pages.push(page);
    for (const link of page.links) {
      let target: URL;
      try {
        target = new URL(link);
      } catch {
        continue;
      }
      if (target.origin !== origin) continue;
      const id = key(target.href);
      target.hash = "";
      if (isLegalPage(target.href, page.linkLabels?.[link])) {
        // It may be waiting already, from a link whose text did not say.
        const waiting = queue.findIndex((url) => key(url) === id);
        if (waiting >= 0) queue.splice(waiting, 1);
        else if (seen.has(id)) continue; // Read before anything said so.
        seen.add(id);
        leave(id, target.href);
        continue;
      }
      if (FILE.test(target.pathname) || seen.has(id)) continue;
      seen.add(id);
      queue.push(target.href);
    }
  }
  return { pages, skipped, stoppedBy };
}
