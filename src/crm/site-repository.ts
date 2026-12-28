import type { SupabaseClient } from "@supabase/supabase-js";
import type { SiteSpec } from "@/spec";
import type { Database } from "@/types/database.types";
import { fontReferencesBelongTo } from "./font-upload";
import {
  SiteRepositoryError,
  checkAuthorId,
  checkChangeSummary,
  checkVersionNumber,
  fromDbError,
  isNotUuid,
  parseForWrite,
  stampRevision,
  toJson,
  toSiteVersion,
  toSiteVersionSummary,
  type Site,
  type SiteVersion,
  type SiteVersionSummary,
} from "./sites";

/**
 * The spec repository (P1.6): read, create, save, list and restore the
 * versions of a site.
 *
 * Rules:
 * - Every function takes the organisation and filters by it, so a site of
 *   another organisation is `not_found`, never returned. (Row-level security
 *   for signed-in users is P5.3; today only a `service_role` client can reach
 *   the tables, so pass a server-side client and never expose it.)
 * - A stored spec is opened with `migrateSpec`, and a spec to be written is
 *   validated with `siteSpecSchema`. The repository owns `meta.version`,
 *   `meta.updatedAt` and `meta.updatedBy`: it sets them on every write.
 * - History is append-only. Every save, and every restore, inserts a new row
 *   with version `current + 1`. No version is ever updated or deleted (the
 *   database refuses it as well).
 * - Concurrency is optimistic. The unique `(site_id, version)` means two
 *   writers of the same next number cannot both succeed; the loser gets
 *   `conflict` and nothing is written.
 * - All functions throw `SiteRepositoryError`.
 */

type Db = SupabaseClient<Database>;

function checkFontReferences(spec: SiteSpec, organisationId: string): void {
  const env: Record<string, string | undefined> = process.env;
  if (
    !fontReferencesBelongTo(spec, organisationId, env.NEXT_PUBLIC_SUPABASE_URL)
  ) {
    throw new SiteRepositoryError(
      "invalid",
      "Uploaded font does not belong to this organisation and storage origin",
    );
  }
}

/**
 * The foreign key that joins a version to its site. `sites` also points at a
 * version (`published_version`, P11.1), so an embed must name which join it
 * means.
 */
const VERSIONS_OF_SITE = "site_versions_site_same_organisation_fkey";
const VERSION_COLUMNS = "version, spec, author_id, change_summary, created_at";
const SUMMARY_COLUMNS = "version, author_id, change_summary, created_at";

/** Most versions `listVersions` returns when no limit is given. */
export const DEFAULT_VERSION_LIST_LIMIT = 100;
/** The most `listVersions` will return, whatever limit is asked for. */
export const MAX_VERSION_LIST_LIMIT = 1000;

function notFound(siteId: string, detail = "") {
  return new SiteRepositoryError(
    "not_found",
    `Site ${siteId} does not exist in this organisation${detail}`,
  );
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/**
 * The site and its current (highest) version, with the spec migrated to the
 * current schema version and validated.
 *
 * Throws `not_found` (no such site in this organisation), `unreadable` (the
 * current version cannot be opened), or `query_failed`.
 */
export async function getSite(
  db: Db,
  input: { organisationId: string; siteId: string },
): Promise<Site> {
  const { organisationId, siteId } = input;
  if (isNotUuid(siteId) || isNotUuid(organisationId)) throw notFound(siteId);

  const { data, error } = await db
    .from("sites")
    .select(
      `id, organisation_id, company_id, created_at, published_version, site_versions!${VERSIONS_OF_SITE}(${VERSION_COLUMNS})`,
    )
    .eq("id", siteId)
    .eq("organisation_id", organisationId)
    .order("version", { referencedTable: "site_versions", ascending: false })
    .limit(1, { referencedTable: "site_versions" })
    .maybeSingle();

  if (error) throw fromDbError(error, `Reading site ${siteId}`);
  if (!data) throw notFound(siteId);

  const row = data.site_versions[0];
  if (!row) {
    throw new SiteRepositoryError(
      "unreadable",
      `Site ${siteId} has no versions, so it cannot be opened`,
    );
  }
  return {
    id: data.id,
    organisationId: data.organisation_id,
    companyId: data.company_id,
    createdAt: data.created_at,
    current: toSiteVersion(row, `Version ${row.version} of site ${siteId}`),
    publishedVersion: data.published_version,
  };
}

/**
 * One saved version, with its spec migrated and validated like `getSite`.
 * Throws `not_found` when the site or the version does not exist in this
 * organisation.
 */
export async function getVersion(
  db: Db,
  input: { organisationId: string; siteId: string; version: number },
): Promise<SiteVersion> {
  const { organisationId, siteId } = input;
  const version = checkVersionNumber(input.version, "The version number");
  if (isNotUuid(siteId) || isNotUuid(organisationId)) throw notFound(siteId);

  const { data, error } = await db
    .from("site_versions")
    .select(VERSION_COLUMNS)
    .eq("site_id", siteId)
    .eq("organisation_id", organisationId)
    .eq("version", version)
    .maybeSingle();

  if (error) {
    throw fromDbError(error, `Reading version ${version} of site ${siteId}`);
  }
  if (!data) {
    throw new SiteRepositoryError(
      "not_found",
      `Version ${version} of site ${siteId} does not exist in this organisation`,
    );
  }
  return toSiteVersion(data, `Version ${version} of site ${siteId}`);
}

/**
 * The history of a site, newest first, without the specs (use `getVersion`
 * for one). Returns at most `limit` versions (default
 * `DEFAULT_VERSION_LIST_LIMIT`, capped at `MAX_VERSION_LIST_LIMIT`); a history
 * panel that needs more should page, which is for P4.8 to add.
 *
 * Throws `not_found` when the site does not exist in this organisation, so
 * "no history" and "wrong organisation" are never confused.
 */
export async function listVersions(
  db: Db,
  input: {
    organisationId: string;
    siteId: string;
    limit?: number;
    /** Only versions below this number (the paging cursor). */
    before?: number;
  },
): Promise<SiteVersionSummary[]> {
  const { organisationId, siteId } = input;
  const limit = Math.min(
    checkVersionNumber(input.limit ?? DEFAULT_VERSION_LIST_LIMIT, "The limit"),
    MAX_VERSION_LIST_LIMIT,
  );
  const before =
    input.before === undefined
      ? undefined
      : checkVersionNumber(input.before, "The paging cursor");
  if (isNotUuid(siteId) || isNotUuid(organisationId)) throw notFound(siteId);

  let query = db
    .from("sites")
    .select(`id, site_versions!${VERSIONS_OF_SITE}(${SUMMARY_COLUMNS})`)
    .eq("id", siteId)
    .eq("organisation_id", organisationId);
  if (before !== undefined) {
    query = query.lt("site_versions.version", before);
  }
  const { data, error } = await query
    .order("version", { referencedTable: "site_versions", ascending: false })
    .limit(limit, { referencedTable: "site_versions" })
    .maybeSingle();

  if (error) throw fromDbError(error, `Listing versions of site ${siteId}`);
  if (!data) throw notFound(siteId);
  return data.site_versions.map(toSiteVersionSummary);
}

/** The highest version number of a site, or `null` when it has none. */
async function latestVersionNumber(
  db: Db,
  organisationId: string,
  siteId: string,
): Promise<number | null> {
  const { data, error } = await db
    .from("site_versions")
    .select("version")
    .eq("site_id", siteId)
    .eq("organisation_id", organisationId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw fromDbError(error, `Reading site ${siteId}`);
  return data?.version ?? null;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/**
 * Creates a site and its version 1 in one transaction (the database function
 * `create_site`), so a site with no versions cannot be left behind.
 *
 * The site id is generated here and written into `spec.meta.id`; the
 * repository also sets `meta.version` (1), `updatedAt` and `updatedBy`.
 * `companyId` must belong to `organisationId` and `authorId` must be an auth
 * user (otherwise `not_found`). An invalid spec is `invalid` and nothing is
 * written. Returns the site as `getSite` would.
 */
export async function createSite(
  db: Db,
  input: {
    organisationId: string;
    companyId: string;
    /** A complete site spec. `meta.id`, `version`, `updatedAt` and `updatedBy` are replaced. */
    spec: unknown;
    authorId: string;
    changeSummary?: string;
  },
): Promise<Site> {
  const { organisationId, companyId, authorId } = input;
  const changeSummary = checkChangeSummary(input.changeSummary ?? "");
  if (isNotUuid(organisationId) || isNotUuid(companyId)) {
    throw new SiteRepositoryError(
      "not_found",
      `Company ${companyId} does not exist in this organisation`,
    );
  }
  checkAuthorId(authorId);

  const siteId = crypto.randomUUID();
  const spec = parseForWrite(
    stampRevision(input.spec, {
      version: 1,
      authorId,
      now: new Date(),
      siteId,
    }),
    siteId,
  );
  checkFontReferences(spec, organisationId);

  const { data, error } = await db.rpc("create_site", {
    p_organisation_id: organisationId,
    p_company_id: companyId,
    p_site_id: siteId,
    p_spec: toJson(spec),
    p_author_id: authorId,
    p_change_summary: changeSummary,
  });
  if (error)
    throw fromDbError(error, `Creating a site in company ${companyId}`);

  // Both rows were inserted in one transaction, so they share this timestamp.
  return {
    id: siteId,
    organisationId,
    companyId,
    createdAt: data,
    publishedVersion: null,
    current: {
      version: 1,
      spec,
      authorId,
      changeSummary,
      createdAt: data,
    },
  };
}

/**
 * Inserts `spec` as `version` of the site. `spec` is already validated and
 * stamped. A unique violation means another writer inserted that number first.
 */
async function insertVersion(
  db: Db,
  row: {
    organisationId: string;
    siteId: string;
    version: number;
    spec: SiteSpec;
    authorId: string;
    changeSummary: string;
  },
  what: string,
  baseVersion?: number,
): Promise<SiteVersion> {
  const { data, error } = await db
    .from("site_versions")
    .insert({
      organisation_id: row.organisationId,
      site_id: row.siteId,
      version: row.version,
      spec: toJson(row.spec),
      author_id: row.authorId,
      change_summary: row.changeSummary,
    })
    .select(SUMMARY_COLUMNS)
    .single();
  if (error) throw fromDbError(error, what, { baseVersion });
  return { ...toSiteVersionSummary(data), spec: row.spec };
}

/**
 * Saves `spec` as a new version of the site: `baseVersion + 1`.
 *
 * `baseVersion` is the version the caller started editing from (the
 * `current.version` it got from `getSite`). If the site's current version is
 * not that, someone saved in between and the save is refused with `conflict`
 * (carrying `baseVersion` and `currentVersion`); nothing is written. A race
 * between two saves from the same base is caught by the unique
 * `(site_id, version)`: one wins, the other gets `conflict`. So a version
 * number is never skipped, and a stale editor never overwrites newer work.
 *
 * The spec is validated with `siteSpecSchema` (`invalid` with `issues`), its
 * `meta.id` must be this site's, and `meta.version`, `updatedAt` and
 * `updatedBy` are set by the repository.
 */
export async function saveSite(
  db: Db,
  input: {
    organisationId: string;
    siteId: string;
    baseVersion: number;
    spec: unknown;
    authorId: string;
    changeSummary?: string;
  },
): Promise<SiteVersion> {
  const { organisationId, siteId, authorId } = input;
  const baseVersion = checkVersionNumber(input.baseVersion, "The base version");
  const changeSummary = checkChangeSummary(input.changeSummary ?? "");
  if (isNotUuid(siteId) || isNotUuid(organisationId)) throw notFound(siteId);
  checkAuthorId(authorId);

  const next = baseVersion + 1;
  const spec = parseForWrite(
    stampRevision(input.spec, { version: next, authorId, now: new Date() }),
    siteId,
  );
  checkFontReferences(spec, organisationId);

  const current = await latestVersionNumber(db, organisationId, siteId);
  if (current === null) throw notFound(siteId, " or has no versions");
  if (current !== baseVersion) {
    throw new SiteRepositoryError(
      "conflict",
      `Site ${siteId} is at version ${current}, not ${baseVersion}: someone else saved first. Reload and try again.`,
      { baseVersion, currentVersion: current },
    );
  }

  return insertVersion(
    db,
    { organisationId, siteId, version: next, spec, authorId, changeSummary },
    `Saving site ${siteId}`,
    baseVersion,
  );
}

/**
 * Restores an old version by saving a copy of it as a new version
 * (`current + 1`). History is untouched: the old version stays as it was, and
 * the restore is one more entry in it.
 *
 * The copy is the old spec migrated to the current schema, with
 * `meta.version`, `updatedAt` and `updatedBy` rewritten for the new row (the
 * rest, including `meta.id`, is as it was). The default change summary is
 * `Restored version N`. Restoring the current version is allowed and creates
 * an identical new one.
 *
 * Throws `not_found` (site or version), `unreadable` (the old version cannot
 * be opened), `conflict` (someone saved between the read and the insert;
 * nothing is written) or `invalid` (the old spec no longer passes the schema
 * on write, which `unreadable` normally catches first).
 */
export async function restoreVersion(
  db: Db,
  input: {
    organisationId: string;
    siteId: string;
    /** The version to copy. */
    version: number;
    authorId: string;
    changeSummary?: string;
    /**
     * The version the caller was looking at as current (P4.8). When given and
     * the site has moved on, the restore is refused with `conflict` and
     * nothing is written, like `saveSite`. Without it the copy lands on top of
     * whatever is newest.
     */
    baseVersion?: number;
  },
): Promise<SiteVersion> {
  const { organisationId, siteId, authorId } = input;
  checkAuthorId(authorId);
  const old = await getVersion(db, {
    organisationId,
    siteId,
    version: input.version,
  });
  const changeSummary = checkChangeSummary(
    input.changeSummary ?? `Restored version ${old.version}`,
  );

  const current = await latestVersionNumber(db, organisationId, siteId);
  if (current === null) throw notFound(siteId, " or has no versions");
  if (input.baseVersion !== undefined) {
    const base = checkVersionNumber(input.baseVersion, "The base version");
    if (current !== base) {
      throw new SiteRepositoryError(
        "conflict",
        `Site ${siteId} is at version ${current}, not ${base}: someone else saved first. Reload and try again.`,
        { baseVersion: base, currentVersion: current },
      );
    }
  }

  const next = current + 1;
  // A restore copies the old spec. It never publishes or unpublishes: that is
  // the pointer, which it leaves alone (P11.1). A stored `published` status,
  // which earlier builds wrote, is written as `draft`: a save can no longer
  // move a site into it.
  const spec = parseForWrite(
    stampRevision(
      {
        ...old.spec,
        meta: {
          ...old.spec.meta,
          status:
            old.spec.meta.status === "published"
              ? "draft"
              : old.spec.meta.status,
        },
      },
      { version: next, authorId, now: new Date() },
    ),
    siteId,
  );
  return insertVersion(
    db,
    { organisationId, siteId, version: next, spec, authorId, changeSummary },
    `Restoring version ${old.version} of site ${siteId}`,
    current,
  );
}
