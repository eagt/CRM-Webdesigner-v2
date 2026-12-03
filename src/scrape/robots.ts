import robotsParser from "robots-parser";
import { SCRAPER_USER_AGENT } from "./fetch-scraper";

/**
 * robots.txt (P7.1), read as RFC 9309 says: a missing file (any 4xx) allows
 * everything; a server error or no answer allows nothing, because the rules
 * cannot be known. The rules for our user agent apply, else those for `*`.
 */

export interface Robots {
  isAllowed(url: string): boolean;
}

export interface RobotsOptions {
  fetch?: typeof globalThis.fetch;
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
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const userAgent = options.userAgent ?? SCRAPER_USER_AGENT;
  const address = new URL("/robots.txt", origin).href;
  let response: Response;
  try {
    response = await fetchImpl(address, {
      headers: { "user-agent": userAgent },
      redirect: "follow",
      signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
    });
  } catch {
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
