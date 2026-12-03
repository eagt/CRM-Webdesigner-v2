import type { SiteSource } from "./schema";

/**
 * The address a URL import starts from (P7.7), kept in `source.sourceUrl` so
 * the site can be imported again from the same place.
 *
 * What the person typed is tidied the same way every time: spaces around it
 * removed, `https://` added when no scheme was typed, http(s) only, no login
 * (a name or password in an address is a secret and must not be stored in the
 * spec, its versions or an export), no fragment (it never reaches the server).
 * The host is lower case, as `URL` gives it; the path, query and case of the
 * path are kept. `null` when it is not a web address.
 *
 * It is the address the person asked for, not where the site sent the
 * scraper (the crawl reads that, P7.9): importing again starts from the same
 * request. Blocking private and internal hosts is done by `importAddress` and
 * the scraper's address guard (`src/scrape`, P7.8), not here.
 */
export function normaliseSourceUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!url.hostname || url.username || url.password) return null;
  url.hash = "";
  return url.href;
}

/**
 * The address a stored site was imported from, for importing it again.
 * `null` for a site made from the questionnaire.
 */
export function readSourceUrl(source: SiteSource): string | null {
  return source.origin === "url" ? source.sourceUrl : null;
}
