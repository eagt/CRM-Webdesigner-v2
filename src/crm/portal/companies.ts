import { z } from "zod";
import type { SiteSpec } from "@/spec";
import { getCompanyAccess, listAssignedCompanies } from "../access";
import { listCompanies, listSites } from "../archive";
import { getSite, getVersion, listVersions } from "../site-repository";
import type { Viewer } from "./viewer";

/**
 * What the client portal reads (P6.1): the companies a person may see, one
 * company with its site, and the site's history, all READ ONLY. Nothing here
 * writes. The rule is the brief's "view company and preview" and "view version
 * history" rows: an administrator sees every live company of their
 * organisation, a team member or client only the companies they are assigned to.
 *
 * A company the person may not see is "not found", the same answer as one that
 * does not exist, so the page never reveals that another company exists.
 * Every function takes the `Viewer` (organisation and person from the session,
 * never from the request) and returns an outcome; none throws.
 */

/** Versions listed on the portal page. Older ones can be asked for by number. */
export const PORTAL_HISTORY_LIMIT = 50;

export interface PortalCompany {
  id: string;
  name: string;
}

export type CompanyListOutcome =
  { ok: true; companies: PortalCompany[] } | { ok: false; code: "failed" };

/** The companies the viewer may see, oldest first. */
export async function listViewableCompanies(
  viewer: Viewer,
): Promise<CompanyListOutcome> {
  try {
    const live = await listCompanies(viewer.db, {
      organisationId: viewer.organisationId,
    });
    if (viewer.role === "admin") return { ok: true, companies: live };
    const assigned = new Set(
      await listAssignedCompanies(viewer.db, {
        organisationId: viewer.organisationId,
        userId: viewer.userId,
      }),
    );
    return {
      ok: true,
      companies: live
        .filter((company) => assigned.has(company.id))
        .map(({ id, name }) => ({ id, name })),
    };
  } catch {
    return { ok: false, code: "failed" };
  }
}

/**
 * May the viewer see this company? It must be a live company of the viewer's
 * own organisation, and the viewer an administrator or assigned to it. The
 * organisation is checked here, not left to the caller: an administrator's
 * role says nothing about another organisation's companies.
 */
export async function mayViewCompany(
  viewer: Viewer,
  companyId: string,
): Promise<boolean> {
  if (!z.uuid().safeParse(companyId).success) return false;
  const company = await viewer.db
    .from("companies")
    .select("id")
    .eq("id", companyId)
    .eq("organisation_id", viewer.organisationId)
    .is("archived_at", null)
    .maybeSingle();
  if (company.error || !company.data) return false;
  const access = await getCompanyAccess(viewer.db, {
    organisationId: viewer.organisationId,
    companyId,
    userId: viewer.userId,
  });
  return access !== null && (access.role === "admin" || access.assigned);
}

export interface PortalVersion {
  version: number;
  summary: string;
  createdAt: string;
}

export interface PortalSite {
  id: string;
  /** The highest version. */
  latestVersion: number;
  /** The version being shown (the latest unless one was asked for). */
  shownVersion: number;
  spec: SiteSpec;
  /** Newest first. */
  history: PortalVersion[];
  /** More versions exist than `history` lists. */
  historyTruncated: boolean;
}

export type CompanyViewOutcome =
  | {
      ok: true;
      company: PortalCompany;
      /** Live sites of the company, oldest first (usually one). */
      sites: { id: string }[];
      /** `null` when the company has no site yet. */
      site: PortalSite | null;
      /** The asked-for version does not exist: the latest is shown instead. */
      versionMissing: boolean;
    }
  | { ok: false; code: "not_found" | "failed" };

export interface CompanyViewRequest {
  companyId: string;
  /** Which of the company's sites; the first when absent or not the company's. */
  siteId?: string;
  /** Which version to show; the latest when absent. */
  version?: number;
}

export async function loadCompanyView(
  viewer: Viewer,
  request: CompanyViewRequest,
): Promise<CompanyViewOutcome> {
  try {
    if (!(await mayViewCompany(viewer, request.companyId))) {
      return { ok: false, code: "not_found" };
    }
    const live = await listCompanies(viewer.db, {
      organisationId: viewer.organisationId,
    });
    const company = live.find((p) => p.id === request.companyId);
    if (!company) return { ok: false, code: "not_found" };

    const sites = await listSites(viewer.db, {
      organisationId: viewer.organisationId,
      companyId: company.id,
    });
    const chosen =
      sites.find((s) => s.id === request.siteId) ?? sites[0] ?? null;
    const base = {
      ok: true as const,
      company: { id: company.id, name: company.name },
      sites: sites.map((s) => ({ id: s.id })),
    };
    if (!chosen) return { ...base, site: null, versionMissing: false };

    const latest = await getSite(viewer.db, {
      organisationId: viewer.organisationId,
      siteId: chosen.id,
    });
    const rows = await listVersions(viewer.db, {
      organisationId: viewer.organisationId,
      siteId: chosen.id,
      limit: PORTAL_HISTORY_LIMIT + 1,
    });
    let shown = { version: latest.current.version, spec: latest.current.spec };
    let versionMissing = false;
    if (
      request.version !== undefined &&
      request.version !== latest.current.version
    ) {
      try {
        const asked = await getVersion(viewer.db, {
          organisationId: viewer.organisationId,
          siteId: chosen.id,
          version: request.version,
        });
        shown = { version: asked.version, spec: asked.spec };
      } catch {
        versionMissing = true;
      }
    }
    return {
      ...base,
      site: {
        id: chosen.id,
        latestVersion: latest.current.version,
        shownVersion: shown.version,
        spec: shown.spec,
        history: rows.slice(0, PORTAL_HISTORY_LIMIT).map((row) => ({
          version: row.version,
          summary: row.changeSummary,
          createdAt: row.createdAt,
        })),
        historyTruncated: rows.length > PORTAL_HISTORY_LIMIT,
      },
      versionMissing,
    };
  } catch {
    return { ok: false, code: "failed" };
  }
}
