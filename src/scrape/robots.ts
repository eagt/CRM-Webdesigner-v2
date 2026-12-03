import robotsParser from "robots-parser";
import { SCRAPER_USER_AGENT } from "./fetch-scraper";
import { guardedFetch, type NetworkOptions } from "./guard";
import { ScrapeError } from "./types";

/**
 * robots.txt (P7.1), read as RFC 9309 says: a missing file (any 4xx) allows
 * everything; a server error or no answer allows nothing, because the rules
 * cannot be known. The rules for our user agent apply, else those for `*`.
 *
 * Fetched through `guardedFetch` (P7.8). A robots.txt at, or redirecting to,
 * a private address is our refusal, not the site's wish, so it fails the
 * import (`unsafe-address`) instead of reading as "allow nothing".
 */

export interface Robots {
  isAllowed(url: string): boolean;
}

export interface RobotsOptions extends NetworkOptions {
  userAgent?: string;
  timeoutMs?: number;
}

const ALLOW_ALL: Robots = { isAllowed: () => true };
const ALLOW_NONE: Robots = { isAllowed: () => false };

/** At most this much of robots.txt is read (RFC 9309 asks crawlers to read at least 500 KiB). */
const MAX_ROBOTS_BYTES = 512_000;

export async function fetchRobots(
  origin: string,
  options: RobotsOptions = {},
): Promise<Robots> {
  const fetchImpl = guardedFetch({
    fetch: options.fetch,
    resolve: options.resolve,
  });
  const userAgent = options.userAgent ?? SCRAPER_USER_AGENT;
  const address = new URL("/robots.txt", origin).href;
  let response: Response;
  try {
    response = await fetchImpl(address, {
      headers: { "user-agent": userAgent },
      signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
    });
  } catch (error) {
    if (error instanceof ScrapeError && error.kind === "unsafe-address") {
      throw error;
    }
    return ALLOW_NONE;
  }
  if (response.status >= 400 && response.status < 500) return ALLOW_ALL;
  if (!response.ok) return ALLOW_NONE;
  const body = (await response.text()).slice(0, MAX_ROBOTS_BYTES);
  const rules = robotsParser(address, body);
  const agent = "SiteImporter";
  return {
    isAllowed: (url) => rules.isAllowed(url, agent) !== false,
  };
}
