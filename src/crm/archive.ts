import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database.types";

/**
 * Archive instead of delete (P5.4a). Nothing with history is deleted by the
 * application; a company or site is archived by stamping `archived_at`, and
 * un-archived by clearing it. An archived row keeps its history, stays
 * readable by id (so a client can still export), and takes no new version (the
 * database refuses it). The lists here hide it, and a site in an archived
 * company is hidden with the company.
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
  table: "companies" | "sites",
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

/** Archive a company (and so hide its sites). Archiving twice keeps the first time. */
export async function archiveCompany(
  db: Db,
  input: { organisationId: string; companyId: string },
): Promise<void> {
  const i = ids(input, ["organisationId", "companyId"]);
  await setArchivedOnce(db, "companies", i.organisationId, i.companyId);
}

export async function unarchiveCompany(
  db: Db,
  input: { organisationId: string; companyId: string },
): Promise<void> {
  const i = ids(input, ["organisationId", "companyId"]);
  await setArchived(db, "companies", i.organisationId, i.companyId, null);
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
  table: "companies" | "sites",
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

export interface ListedCompany {
  id: string;
  name: string;
  createdAt: string;
  archivedAt: string | null;
}

export interface ListedSite {
  id: string;
  companyId: string;
  createdAt: string;
  archivedAt: string | null;
}

/** An organisation's companies, oldest first. Archived ones only when asked for. */
export async function listCompanies(
  db: Db,
  input: { organisationId: string; includeArchived?: boolean },
): Promise<ListedCompany[]> {
  const i = ids(input, ["organisationId"]);
  let query = db
    .from("companies")
    .select("id, name, created_at, archived_at")
    .eq("organisation_id", i.organisationId);
  if (!input.includeArchived) query = query.is("archived_at", null);
  const { data, error } = await query
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    throw new ArchiveError("query_failed", "Listing companies failed", {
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
 * An organisation's sites, oldest first, optionally of one company. A site is
 * hidden when it is archived or when its company is, unless `includeArchived`.
 */
export async function listSites(
  db: Db,
  input: {
    organisationId: string;
    companyId?: string;
    includeArchived?: boolean;
  },
): Promise<ListedSite[]> {
  const i = ids(input, ["organisationId"]);
  if (input.companyId !== undefined) ids(input, ["companyId"]);
  let query = db
    .from("sites")
    .select(
      "id, company_id, created_at, archived_at, companies!inner(archived_at)",
    )
    .eq("organisation_id", i.organisationId);
  if (input.companyId !== undefined)
    query = query.eq("company_id", input.companyId);
  if (!input.includeArchived) {
    query = query.is("archived_at", null).is("companies.archived_at", null);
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
    companyId: r.company_id,
    createdAt: r.created_at,
    archivedAt: r.archived_at,
  }));
}
