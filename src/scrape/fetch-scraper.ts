import { guardedFetch, type NetworkOptions } from "./guard";
import { isLegalPage } from "./legal";
import { extractPage } from "./parse";
import { isTimeout, readLimited } from "./read";
import { ScrapeError, type Scraper, type ScrapedPage } from "./types";

/**
 * The default scraper (P7.1): plain `fetch` and an HTML parser, run on our
 * own server. Free, no account, no browser: a page whose text is written by
 * JavaScript after it loads comes back nearly empty (P7.7 tells the person).
 * Another scraper (for example Firecrawl, which needs an account) can take its
 * place behind the same `Scraper` interface.
 *
 * Every request and redirect hop goes through `guardedFetch` (P7.8): no
 * private, internal or reserved address, at most `MAX_REDIRECTS` hops. A
 * redirect to a legal page is not followed (X.11).
 */

/**
 * A plain user agent: says it is an importer, names no person, product or
 * address (sites see it in their logs).
 */
export const SCRAPER_USER_AGENT =
  "Mozilla/5.0 (compatible; SiteImporter/1.0; +https://example.invalid/bot)";

export interface FetchScraperOptions extends NetworkOptions {
  userAgent?: string;
  /** Per page, in ms. */
  timeoutMs?: number;
  /** Per page, in bytes of HTML. */
  maxBytes?: number;
}

export const DEFAULT_PAGE_TIMEOUT_MS = 10_000;
export const DEFAULT_PAGE_MAX_BYTES = 2_000_000;

const HTML = /^(text\/html|application\/xhtml\+xml)\b/i;

/** The http(s) address, or a `ScrapeError` of kind `invalid-url`. */
export function httpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ScrapeError("invalid-url", raw, "Not a web address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ScrapeError(
      "invalid-url",
      raw,
      "Only http and https addresses can be read.",
    );
  }
  return url;
}

async function readText(
  response: Response,
  url: string,
  maxBytes: number,
): Promise<string> {
  const bytes = await readLimited(
    response,
    url,
    maxBytes,
    "The page is too large to read.",
  );
  const charset = /charset=([^;]+)/i
    .exec(response.headers.get("content-type") ?? "")?.[1]
    ?.trim();
  try {
    return new TextDecoder(charset || "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

export function createFetchScraper(options: FetchScraperOptions = {}): Scraper {
  const fetchImpl = guardedFetch({
    fetch: options.fetch,
    resolve: options.resolve,
    refuse: (url) => isLegalPage(url.href),
  });
  const userAgent = options.userAgent ?? SCRAPER_USER_AGENT;
  const timeoutMs = options.timeoutMs ?? DEFAULT_PAGE_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_PAGE_MAX_BYTES;

  return {
    async scrape(raw: string): Promise<ScrapedPage> {
      const url = httpUrl(raw).href;
      let response: Response;
      try {
        response = await fetchImpl(url, {
          headers: {
            "user-agent": userAgent,
            accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (error instanceof ScrapeError) throw error;
        if (isTimeout(error)) {
          throw new ScrapeError(
            "timeout",
            url,
            "The site did not answer in time.",
          );
        }
        throw new ScrapeError("network", url, "The site could not be reached.");
      }
      const finalUrl = response.url || url;
      if (!response.ok) {
        await response.body?.cancel();
        throw new ScrapeError(
          "http",
          finalUrl,
          `The site answered with an error (${response.status}).`,
          response.status,
        );
      }
      if (!HTML.test(response.headers.get("content-type") ?? "")) {
        await response.body?.cancel();
        throw new ScrapeError(
          "not-html",
          finalUrl,
          "This address is not a web page.",
        );
      }
      let html: string;
      try {
        html = await readText(response, finalUrl, maxBytes);
      } catch (error) {
        if (error instanceof ScrapeError) throw error;
        throw new ScrapeError(
          isTimeout(error) ? "timeout" : "network",
          finalUrl,
          "The page could not be read in full.",
        );
      }
      return { ...extractPage(html, finalUrl), status: response.status, html };
    },
  };
}
