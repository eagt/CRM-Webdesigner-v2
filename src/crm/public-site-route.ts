import type { NextApiRequest, NextApiResponse } from "next";
import { reportError } from "@/monitoring";
import { LIVE_FONTS_BASE, serveLiveFont } from "./live-fonts";
import { readSectionCss } from "@/renderer/section-css";
import {
  PUBLIC_SITE_BASE,
  createPublicClient,
  liveHostFor,
  loadPublishedSite,
  lookupFromRequest,
  publicHeaders,
  publicRedirect,
  publicSitesEnabled,
  servePublicPage,
  servePublicSeo,
  siteUrlFor,
  slugFromSegments,
  type PublishedSite,
  type SiteLookup,
} from "./public-site";

/**
 * The request handling shared by the two public routes (P11.2, P11.3), so a
 * site is served the same way whichever address reaches it:
 *
 * - `"id"`: `GET /live/<site id>/<page>` (`src/pages/api/live/...`). Links
 *   stay under `/live/<id>`. The canonical address is the site's live custom
 *   domain when it has one, else our own address.
 * - `"host"`: `GET /<page>` on a verified custom domain, reached by a rewrite
 *   on the `Host` header (`next.config.ts`, `src/crm/domains/rewrites.ts`) to
 *   `src/pages/api/live-host/...`. The site sits at the root of the host, and
 *   its canonical address, sitemap and `robots.txt` are that host's.
 *
 * Off until the owner sets `PUBLIC_SITES_ENABLED=true`. Every answer that is
 * not a page, a switched-off site included, is the same plain 404, so nobody
 * can tell "off" from "not published" from "no such site" from "host not
 * verified". The Pages Router route files hold nothing else (see
 * `src/pages/README.md`).
 */

export type PublicRouteMode = "id" | "host";

const REPORT_PATH: Record<PublicRouteMode, string> = {
  id: "/live/:id",
  host: "/live-host",
};

/** The path segments of a request address, query string left out. */
function pathSegments(url: string | undefined): string[] {
  const path = (url ?? "").split(/[?#]/, 1)[0];
  return path.split("/").filter(Boolean);
}

export async function servePublicRequest(
  req: NextApiRequest,
  res: NextApiResponse,
  mode: PublicRouteMode,
): Promise<void> {
  const missing = () => {
    for (const [key, value] of Object.entries(publicHeaders("missing"))) {
      res.setHeader(key, value);
    }
    res.status(404).send("Not found");
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    res.status(405).send("Method not allowed");
    return;
  }
  if (!publicSitesEnabled()) return missing();

  // A custom domain's own `/site-fonts/...` (X.33): the page's font links stay
  // on its host, so the rewrite that sends every foreign host here lands them
  // in the fonts handler. (A page of that name on such a site is shadowed.)
  if (mode === "host") {
    const segs = pathSegments(req.url);
    if (segs[0] === LIVE_FONTS_BASE.slice(1))
      return serveLiveFont(req, res, segs.slice(1));
  }

  const lookup: SiteLookup | null =
    mode === "id"
      ? lookupFromRequest({
          siteId: typeof req.query.siteId === "string" ? req.query.siteId : "",
        })
      : lookupFromRequest({ host: String(req.headers.host ?? "") });
  // The id route takes its page from the router. The host route reads the
  // address the visitor asked for: after a rewrite onto a catch-all route Next
  // 16 puts the destination's own path in `slug` for `/` (found by running
  // it), and `req.url` is still what was asked.
  const slug = slugFromSegments(
    mode === "id" ? req.query.slug : pathSegments(req.url),
  );
  const db = createPublicClient();
  if (!lookup || slug === null || !db) return missing();

  let published: PublishedSite | null;
  try {
    published = await loadPublishedSite(db, lookup);
  } catch (error) {
    // The one place this route swallows an error: tell monitoring (X.2).
    await reportError(error, {
      where: "live:load-published-site",
      path: REPORT_PATH[mode],
    });
    // A database outage is not "not found": do not let a CDN keep it.
    res.setHeader("Cache-Control", "no-store");
    res.status(503).send("Unavailable");
    return;
  }
  if (!published) return missing();

  const send = (kind: "page" | "sitemap" | "robots", body: string) => {
    for (const [key, value] of Object.entries(publicHeaders(kind))) {
      res.setHeader(key, value);
    }
    res.status(200).send(req.method === "HEAD" ? "" : body);
  };

  // Where the site is mounted, and the address it names as its own.
  const basePath =
    mode === "id" ? `${PUBLIC_SITE_BASE}/${published.siteId}` : "";
  let siteUrl: string | null;
  if (lookup.by === "host") {
    siteUrl = `https://${lookup.host}`;
  } else {
    let liveHost: string | null = null;
    try {
      liveHost = await liveHostFor(db, published.siteId);
    } catch (error) {
      // The page is still served, under our own address.
      await reportError(error, {
        where: "live:live-host",
        path: REPORT_PATH[mode],
      });
    }
    siteUrl = siteUrlFor(published.siteId, liveHost);
  }

  // The spec's redirects first (P11.4): an explicit rule wins.
  const redirect = publicRedirect(
    published.spec,
    published.siteId,
    slug,
    basePath,
  );
  if (redirect) {
    for (const [key, value] of Object.entries(publicHeaders("redirect"))) {
      res.setHeader(key, value);
    }
    res.setHeader("Location", redirect.location);
    res.status(redirect.status).send("");
    return;
  }

  const html = servePublicPage(published.spec, published.siteId, slug, {
    sectionCss: readSectionCss(),
    siteUrl,
    basePath,
  });
  if (html !== null) return send("page", html);

  // Not a page: the search-engine files (a page of that name would win).
  if (slug === "sitemap.xml" || slug === "robots.txt") {
    const text = servePublicSeo(published.spec, slug, siteUrl);
    if (text !== null)
      return send(slug === "sitemap.xml" ? "sitemap" : "robots", text);
  }
  return missing();
}
