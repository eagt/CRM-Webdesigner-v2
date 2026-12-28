/**
 * Search-engine files of a served site (P11.4), as pure text. The caller
 * decides which pages are listed; nothing here reads a spec or the network.
 */

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

const escapeXml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]!);

/** `sitemap.xml` for these absolute addresses, in the order given. */
export function sitemapXml(urls: readonly string[]): string {
  const entries = urls
    .map((url) => `  <url><loc>${escapeXml(url)}</loc></url>\n`)
    .join("");
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    entries +
    "</urlset>\n"
  );
}

/**
 * `robots.txt`: every crawler may read everything (a page that should stay
 * out of search says so with `noindex`, which a crawler can only see if it
 * may fetch the page), plus the sitemap's address when there is one.
 */
export function robotsTxt(siteUrl: string | null): string {
  const base = "User-agent: *\nAllow: /\n";
  return siteUrl ? `${base}\nSitemap: ${siteUrl}/sitemap.xml\n` : base;
}
