import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database.types";

/**
 * Archive instead of delete (P5.4a). Nothing with history is deleted by the
 * application; a project or site is archived by stamping `archived_at`, and
 * un-archived by clearing it. An archived row keeps its history, stays
 * readable by id (so a client can still export), and takes no new version (the
 * database refuses it). The lists here hide it, and a site in an archived
 * project is hidden with the project.
 *
 * Server code only, with a `service_role` client, after the caller has checked
 * that the person is an administrator of the organisation (there is no policy
 * that lets a person's own session set `archived_at`). Erasing for good is not
 * here: it is the owner-only SQL functions of the same migration.
 */

type Db = SupabaseClient<Database>;
const uuid = z.uuid();

export type ArchiveErrorCode = "invalid" | "not_found" | "query_failed";

export class ArchiveError extends Error {
  constructor(
    readonly code: ArchiveErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ArchiveError";
  }
}

function ids(input: unknown, keys: readonly string[]): Record<string, string> {
  const result = z
    .object(Object.fromEntries(keys.map((k) => [k, uuid])))
    .safeParse(input);
  if (!result.success) {
    throw new ArchiveError("invalid", "The request is not valid");
  }
  return result.data as Record<string, string>;
}

async function setArchived(
  db: Db,
  table: "projects" | "sites",
  organisationId: string,
  id: string,
  at: string | null,
): Promise<void> {
  const { data, error } = await db
    .from(table)
    .update({ archived_at: at })
    .eq("id", id)
    .eq("organisation_id", organisationId)
    .select("id");
  if (error) {
    throw new ArchiveError("query_failed", `${table} update failed`, {
      cause: error,
    });
  }
  if (!data?.length) {
    throw new ArchiveError("not_found", `No such ${table.slice(0, -1)}`);
  }
}

/** Archive a project (and so hide its sites). Archiving twice keeps the first time. */
export async function archiveProject(
  db: Db,
  input: { organisationId: string; projectId: string },
): Promise<void> {
  const i = ids(input, ["organisationId", "projectId"]);
  await setArchivedOnce(db, "projects", i.organisationId, i.projectId);
}

export async function unarchiveProject(
  db: Db,
  input: { organisationId: string; projectId: string },
): Promise<void> {
  const i = ids(input, ["organisationId", "projectId"]);
  await setArchived(db, "projects", i.organisationId, i.projectId, null);
}

export async function archiveSite(
  db: Db,
  input: { organisationId: string; siteId: string },
): Promise<void> {
  const i = ids(input, ["organisationId", "siteId"]);
  await setArchivedOnce(db, "sites", i.organisationId, i.siteId);
}

export async function unarchiveSite(
  db: Db,
  input: { organisationId: string; siteId: string },
): Promise<void> {
  const i = ids(input, ["organisationId", "siteId"]);
  await setArchived(db, "sites", i.organisationId, i.siteId, null);
}

/** Stamps the time only when the row is live, so archiving twice keeps the first time. */
async function setArchivedOnce(
  db: Db,
  table: "projects" | "sites",
  organisationId: string,
  id: string,
): Promise<void> {
  const { data: row, error } = await db
    .from(table)
    .select("archived_at")
    .eq("id", id)
    .eq("organisation_id", organisationId)
    .maybeSingle();
  if (error) {
    throw new ArchiveError("query_failed", `${table} read failed`, {
      cause: error,
    });
  }
  if (!row)
    throw new ArchiveError("not_found", `No such ${table.slice(0, -1)}`);
  if (row.archived_at !== null) return;
  await setArchived(db, table, organisationId, id, new Date().toISOString());
}

export interface ListedProject {
  id: string;
  name: string;
  createdAt: string;
  archivedAt: string | null;
}

export interface ListedSite {
  id: string;
  projectId: string;
  createdAt: string;
  archivedAt: string | null;
}

/** An organisation's projects, oldest first. Archived ones only when asked for. */
export async function listProjects(
  db: Db,
  input: { organisationId: string; includeArchived?: boolean },
): Promise<ListedProject[]> {
  const i = ids(input, ["organisationId"]);
  let query = db
    .from("projects")
    .select("id, name, created_at, archived_at")
    .eq("organisation_id", i.organisationId);
  if (!input.includeArchived) query = query.is("archived_at", null);
  const { data, error } = await query
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    throw new ArchiveError("query_failed", "Listing projects failed", {
      cause: error,
    });
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: r.created_at,
    archivedAt: r.archived_at,
  }));
}

/**
 * An organisation's sites, oldest first, optionally of one project. A site is
 * hidden when it is archived or when its project is, unless `includeArchived`.
 */
export async function listSites(
  db: Db,
  input: {
    organisationId: string;
    projectId?: string;
    includeArchived?: boolean;
  },
): Promise<ListedSite[]> {
  const i = ids(input, ["organisationId"]);
  if (input.projectId !== undefined) ids(input, ["projectId"]);
  let query = db
    .from("sites")
    .select(
      "id, project_id, created_at, archived_at, projects!inner(archived_at)",
    )
    .eq("organisation_id", i.organisationId);
  if (input.projectId !== undefined)
    query = query.eq("project_id", input.projectId);
  if (!input.includeArchived) {
    query = query.is("archived_at", null).is("projects.archived_at", null);
  }
  const { data, error } = await query
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    throw new ArchiveError("query_failed", "Listing sites failed", {
      cause: error,
    });
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    projectId: r.project_id,
    createdAt: r.created_at,
    archivedAt: r.archived_at,
  }));
}
