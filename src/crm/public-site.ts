import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { pageSlugs, siteSlugs } from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
import { planPage } from "@/renderer";
import { robotsTxt, sitemapXml } from "@/renderer/seo";
import { redirectRules, REDIRECT_STATUS } from "@/export/redirects";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import type { Database } from "@/types/database.types";
import { supabaseEnv } from "./auth/env";

/**
 * Serving a published site (P11.2). Hosted by us by default (X.1); the export
 * is for clients who want their own hosting.
 *
 * What is served is the spec of `sites.published_version` (P11.1), never the
 * newest version. It is read as the `anon` role through the database function
 * `published_site(site)`, which returns that one spec and nothing else, so the
 * public route holds no `service_role` key and reads nothing that is not
 * public. A site is found by a `SiteLookup`: by id (`/live/<id>`), or by host
 * (P11.3): a custom domain whose owner has proved control of it with a DNS
 * record, served at the root of that host (`published_site_by_host`).
 *
 * Nothing is public until the owner opens it: `PUBLIC_SITES_ENABLED=true`
 * (default off) is checked on every request, and X.3 (security review) comes
 * first. Pure parts are here; the Pages Router route is
 * `src/pages/api/live/[siteId]/[[...slug]].ts` (it imports `react-dom/server`).
 */

/** The public address of a site by id is `/live/<site id>/<page>`. */
export const PUBLIC_SITE_BASE = "/live";

export function publicSitesEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.PUBLIC_SITES_ENABLED === "true";
}

/**
 * The address a site is served at, `<APP_URL>/live/<id>` (P11.4), or `null`
 * when `APP_URL` is not an http(s) address. Used for the canonical address,
 * the social image and the sitemap. It is our own address on purpose: a custom
 * domain (P11.3) takes over only once it is verified and serving the site,
 * otherwise the canonical would point at an address that does not answer.
 * `siteUrlFor` makes that switch.
 */
export function publicSiteUrl(
  siteId: string,
  env: Record<string, string | undefined> = process.env,
): string | null {
  const raw = env.APP_URL?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return `${url.origin}${PUBLIC_SITE_BASE}/${siteId}`;
}

/**
 * The address a site names as its own (canonical, sitemap, robots.txt): its
 * live custom domain, once DNS has been seen to point at us (`liveHostFor`),
 * else our own `/live/<id>` address.
 */
export function siteUrlFor(
  siteId: string,
  liveHost: string | null,
  env: Record<string, string | undefined> = process.env,
): string | null {
  return liveHost ? `https://${liveHost}` : publicSiteUrl(siteId, env);
}

export type SiteLookup =
  { by: "id"; siteId: string } | { by: "host"; host: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HOSTNAME =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * The hostname of a `Host` header: lower-case, port and trailing dot dropped.
 * `null` when it is missing or is not a hostname with at least two labels (an
 * address, `localhost`, anything with a space or a comma).
 */
export function hostFromHeader(raw: string | undefined): string | null {
  if (!raw) return null;
  const host = raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  if (host.length > 253 || !HOSTNAME.test(host)) return null;
  // A last label of digits only is an address, not a name.
  return /\.\d+$/.test(host) ? null : host;
}

/** A lookup from what a request carries; `null` when it is not one. */
export function lookupFromRequest(input: {
  siteId?: string;
  host?: string;
}): SiteLookup | null {
  if (input.siteId !== undefined) {
    return UUID.test(input.siteId)
      ? { by: "id", siteId: input.siteId.toLowerCase() }
      : null;
  }
  if (input.host !== undefined) {
    const host = hostFromHeader(input.host);
    return host ? { by: "host", host } : null;
  }
  return null;
}

/** The page slug of the path segments (`""` is home), or `null` if unsafe. */
export function slugFromSegments(
  segments: string | readonly string[] | undefined,
): string | null {
  const list =
    segments === undefined
      ? []
      : typeof segments === "string"
        ? [segments]
        : segments;
  for (const part of list) {
    // eslint-disable-next-line no-control-regex -- control characters are refused on purpose
    if (!part || part.startsWith(".") || /[%\\/\u0000-\u001f]/.test(part)) {
      return null;
    }
  }
  return list.join("/");
}

/** The cache rule. The browser always asks again; the CDN keeps a page 30 s. */
export function publicHeaders(
  kind: "page" | "missing" | "sitemap" | "robots" | "redirect",
): Record<string, string> {
  const cached = "public, max-age=0, s-maxage=30, stale-while-revalidate=0";
  const types = {
    page: "text/html; charset=utf-8",
    sitemap: "application/xml; charset=utf-8",
    robots: "text/plain; charset=utf-8",
    redirect: "text/plain; charset=utf-8",
    missing: "text/plain; charset=utf-8",
  } as const;
  return {
    "Cache-Control": kind === "missing" ? "no-store" : cached,
    "Content-Type": types[kind],
    "X-Content-Type-Options": "nosniff",
  };
}

/** The anon client: the publishable key only. `null` when not configured. */
export function createPublicClient(): SupabaseClient<Database> | null {
  const env = supabaseEnv();
  if (!env) return null;
  return createClient<Database>(env.url, env.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface PublishedSite {
  siteId: string;
  version: number;
  spec: SiteSpec;
}

/**
 * The published version of a site, or `null` (not published, archived, no such
 * site, a host not known yet, or a stored spec that no longer parses). A
 * database error throws, so an outage is never shown as "not found".
 */
export async function loadPublishedSite(
  db: SupabaseClient<Database>,
  lookup: SiteLookup,
): Promise<PublishedSite | null> {
  const { data, error } =
    lookup.by === "id"
      ? await db.rpc("published_site", { p_site_id: lookup.siteId })
      : await db.rpc("published_site_by_host", { p_host: lookup.host });
  if (error) throw new Error(`Reading the published site: ${error.message}`);
  const row = data?.[0];
  if (!row) return null;
  const spec = siteSpecSchema.safeParse(row.spec);
  if (!spec.success) return null;
  return { siteId: row.site_id, version: row.version, spec: spec.data };
}

/**
 * The custom domain a site is reached at (verified, and DNS seen pointing at
 * us), or `null`. A database error throws.
 */
export async function liveHostFor(
  db: SupabaseClient<Database>,
  siteId: string,
): Promise<string | null> {
  const { data, error } = await db.rpc("site_live_host", {
    p_site_id: siteId,
  });
  if (error) throw new Error(`Reading the live host: ${error.message}`);
  return data ?? null;
}

/** The slugs a visitor can open: as the export writes them. */
function servedSlugs(spec: SiteSpec): Set<string> {
  const all = siteSlugs(spec);
  if (spec.meta.layout !== "single") return new Set(all);
  const groups = new Set(pageSlugs(spec).filter((slug) => slug !== ""));
  return new Set(all.filter((slug) => !groups.has(slug)));
}

/**
 * One page of the site as finished HTML (`renderPageHtml`), links under the
 * site's own address, or `null` when the site has no such page.
 */
export function servePublicPage(
  spec: SiteSpec,
  siteId: string,
  slug: string,
  options: {
    sectionCss: readonly string[];
    siteUrl?: string | null;
    /** Where the site is mounted; `""` at the root of its own host. Default `/live/<id>`. */
    basePath?: string;
  },
): string | null {
  if (!servedSlugs(spec).has(slug)) return null;
  return renderPageHtml(spec, slug, {
    sectionCss: options.sectionCss,
    basePath: options.basePath ?? `${PUBLIC_SITE_BASE}/${siteId}`,
    // X.33: the visitor's browser never calls Google; `/site-fonts` serves the fonts.
    fonts: "self",
    ...(options.siteUrl ? { siteUrl: options.siteUrl } : {}),
  });
}

/**
 * `sitemap.xml` or `robots.txt` of the served site (P11.4), or `null` for a
 * sitemap when the site has no address (a sitemap needs absolute addresses).
 * The sitemap lists the pages that are served and not marked `noindex`.
 * Crawlers read `robots.txt` only at the root of a host, so it matters once a
 * custom domain serves the site (P11.3); on the path address the pages'
 * `noindex` and canonical tags do the work.
 */
export function servePublicSeo(
  spec: SiteSpec,
  file: "sitemap.xml" | "robots.txt",
  siteUrl: string | null,
): string | null {
  if (file === "robots.txt") return robotsTxt(siteUrl);
  if (!siteUrl) return null;
  const urls = [...servedSlugs(spec)]
    .filter((slug) => !planPage(spec, slug).head.noIndex)
    .sort()
    .map((slug) => (slug === "" ? siteUrl : `${siteUrl}/${slug}`));
  return sitemapXml(urls);
}

/**
 * The redirect the site's spec asks for at this page address, or `null`.
 * Same rules as the export (`redirectRules`); a path target stays under the
 * site's own address (`basePath`, `""` at the root of its host), a full address
 * is kept. Checked before the pages, so an explicit rule wins.
 */
export function publicRedirect(
  spec: SiteSpec,
  siteId: string,
  slug: string,
  basePath: string = `${PUBLIC_SITE_BASE}/${siteId}`,
): { status: typeof REDIRECT_STATUS; location: string } | null {
  const wanted = `/${slug}`;
  const bare = (path: string) =>
    path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  for (const rule of redirectRules(spec)) {
    if (bare(rule.from) !== wanted) continue;
    const location = /^https?:\/\//i.test(rule.to)
      ? rule.to
      : `${basePath}${rule.to === "/" ? "" : rule.to}` || "/";
    return { status: REDIRECT_STATUS, location };
  }
  return null;
}
