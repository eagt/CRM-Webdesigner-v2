import { z } from "zod";
import type { SiteSpec } from "@/spec";
import { getProjectAccess, listAssignedProjects } from "../access";
import { listProjects, listSites } from "../archive";
import { getSite, getVersion, listVersions } from "../site-repository";
import type { Viewer } from "./viewer";

/**
 * What the client portal reads (P6.1): the projects a person may see, one
 * project with its site, and the site's history, all READ ONLY. Nothing here
 * writes. The rule is the brief's "view project and preview" and "view version
 * history" rows: an administrator sees every live project of their
 * organisation, a team member or client only the projects they are assigned to.
 *
 * A project the person may not see is "not found", the same answer as one that
 * does not exist, so the page never reveals that another project exists.
 * Every function takes the `Viewer` (organisation and person from the session,
 * never from the request) and returns an outcome; none throws.
 */

/** Versions listed on the portal page. Older ones can be asked for by number. */
export const PORTAL_HISTORY_LIMIT = 50;

export interface PortalProject {
  id: string;
  name: string;
}

export type ProjectListOutcome =
  { ok: true; projects: PortalProject[] } | { ok: false; code: "failed" };

/** The projects the viewer may see, oldest first. */
export async function listViewableProjects(
  viewer: Viewer,
): Promise<ProjectListOutcome> {
  try {
    const live = await listProjects(viewer.db, {
      organisationId: viewer.organisationId,
    });
    if (viewer.role === "admin") return { ok: true, projects: live };
    const assigned = new Set(
      await listAssignedProjects(viewer.db, {
        organisationId: viewer.organisationId,
        userId: viewer.userId,
      }),
    );
    return {
      ok: true,
      projects: live
        .filter((project) => assigned.has(project.id))
        .map(({ id, name }) => ({ id, name })),
    };
  } catch {
    return { ok: false, code: "failed" };
  }
}

/**
 * May the viewer see this project? It must be a live project of the viewer's
 * own organisation, and the viewer an administrator or assigned to it. The
 * organisation is checked here, not left to the caller: an administrator's
 * role says nothing about another organisation's projects.
 */
export async function mayViewProject(
  viewer: Viewer,
  projectId: string,
): Promise<boolean> {
  if (!z.uuid().safeParse(projectId).success) return false;
  const project = await viewer.db
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("organisation_id", viewer.organisationId)
    .is("archived_at", null)
    .maybeSingle();
  if (project.error || !project.data) return false;
  const access = await getProjectAccess(viewer.db, {
    organisationId: viewer.organisationId,
    projectId,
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

export type ProjectViewOutcome =
  | {
      ok: true;
      project: PortalProject;
      /** Live sites of the project, oldest first (usually one). */
      sites: { id: string }[];
      /** `null` when the project has no site yet. */
      site: PortalSite | null;
      /** The asked-for version does not exist: the latest is shown instead. */
      versionMissing: boolean;
    }
  | { ok: false; code: "not_found" | "failed" };

export interface ProjectViewRequest {
  projectId: string;
  /** Which of the project's sites; the first when absent or not the project's. */
  siteId?: string;
  /** Which version to show; the latest when absent. */
  version?: number;
}

export async function loadProjectView(
  viewer: Viewer,
  request: ProjectViewRequest,
): Promise<ProjectViewOutcome> {
  try {
    if (!(await mayViewProject(viewer, request.projectId))) {
      return { ok: false, code: "not_found" };
    }
    const live = await listProjects(viewer.db, {
      organisationId: viewer.organisationId,
    });
    const project = live.find((p) => p.id === request.projectId);
    if (!project) return { ok: false, code: "not_found" };

    const sites = await listSites(viewer.db, {
      organisationId: viewer.organisationId,
      projectId: project.id,
    });
    const chosen =
      sites.find((s) => s.id === request.siteId) ?? sites[0] ?? null;
    const base = {
      ok: true as const,
      project: { id: project.id, name: project.name },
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
