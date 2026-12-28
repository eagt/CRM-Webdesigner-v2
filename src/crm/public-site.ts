import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { pageSlugs, siteSlugs } from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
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
 * public. A site is found by a `SiteLookup`: by id now, by host when P11.3 adds
 * custom domains (`loadPublishedSite` finds nothing for a host yet).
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

export type SiteLookup =
  { by: "id"; siteId: string } | { by: "host"; host: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  if (input.host) return { by: "host", host: input.host.toLowerCase() };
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
  kind: "page" | "missing",
): Record<string, string> {
  return {
    "Cache-Control":
      kind === "page"
        ? "public, max-age=0, s-maxage=30, stale-while-revalidate=0"
        : "no-store",
    "Content-Type":
      kind === "page"
        ? "text/html; charset=utf-8"
        : "text/plain; charset=utf-8",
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
  if (lookup.by !== "id") return null; // P11.3 adds the domain lookup.
  const { data, error } = await db.rpc("published_site", {
    p_site_id: lookup.siteId,
  });
  if (error) throw new Error(`Reading the published site: ${error.message}`);
  const row = data?.[0];
  if (!row) return null;
  const spec = siteSpecSchema.safeParse(row.spec);
  if (!spec.success) return null;
  return { siteId: row.site_id, version: row.version, spec: spec.data };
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
  options: { sectionCss: readonly string[] },
): string | null {
  if (!servedSlugs(spec).has(slug)) return null;
  return renderPageHtml(spec, slug, {
    sectionCss: options.sectionCss,
    basePath: `${PUBLIC_SITE_BASE}/${siteId}`,
  });
}
