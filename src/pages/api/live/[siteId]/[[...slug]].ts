import type { NextApiRequest, NextApiResponse } from "next";
import {
  createPublicClient,
  loadPublishedSite,
  lookupFromRequest,
  publicHeaders,
  publicSitesEnabled,
  servePublicPage,
  slugFromSegments,
} from "@/crm/public-site";
import { readSectionCss } from "@/renderer/section-css";

/**
 * `GET /live/<site id>/<page>` (P11.2), reached through a rewrite in
 * `next.config.ts`. Serves the finished HTML of the site's published version.
 * A Pages Router route because the renderer imports `react-dom/server` (see
 * `src/pages/README.md`). Public: no sign-in, no cookie read or written.
 *
 * Off until the owner sets `PUBLIC_SITES_ENABLED=true` (X.3 first). Every
 * answer that is not a page, a switched-off site included, is the same plain
 * 404, so nobody can tell "off" from "not published" from "no such site".
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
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

  const siteId = typeof req.query.siteId === "string" ? req.query.siteId : "";
  const lookup = lookupFromRequest({ siteId });
  const slug = slugFromSegments(req.query.slug);
  const db = createPublicClient();
  if (!lookup || slug === null || !db) return missing();

  let published;
  try {
    published = await loadPublishedSite(db, lookup);
  } catch {
    // A database outage is not "not found": do not let a CDN keep it.
    res.setHeader("Cache-Control", "no-store");
    res.status(503).send("Unavailable");
    return;
  }
  if (!published) return missing();
  const html = servePublicPage(published.spec, published.siteId, slug, {
    sectionCss: readSectionCss(),
  });
  if (html === null) return missing();
  for (const [key, value] of Object.entries(publicHeaders("page"))) {
    res.setHeader(key, value);
  }
  res.status(200).send(req.method === "HEAD" ? "" : html);
}
