import { z } from "zod";
import {
  migrateSpec,
  siteSpecSchema,
  SpecMigrationError,
  type SiteSpec,
  type SpecMigrationErrorCode,
} from "@/spec";
import type { Json } from "@/types/database.types";

/**
 * Sites and their versions (P1.6): the types, the errors and the pure rules of
 * the repository in `site-repository.ts`. Nothing here touches the database.
 */

/** A saved version of a site: the full spec snapshot and who saved it. */
export interface SiteVersion {
  /** 1, 2, 3 ... per site. Equals `spec.meta.version`. */
  version: number;
  /** Validated, and migrated to the current schema version on read. */
  spec: SiteSpec;
  authorId: string;
  changeSummary: string;
  createdAt: string;
}

/** A version without its spec: what a history list needs. */
export type SiteVersionSummary = Omit<SiteVersion, "spec">;

/** A site and its current (highest) version. */
export interface Site {
  id: string;
  organisationId: string;
  companyId: string;
  createdAt: string;
  current: SiteVersion;
  /**
   * The version that is live (P11.1), or `null` when the site is not
   * published. Not a version of its own: publishing writes no spec version.
   */
  publishedVersion: number | null;
}

export type SiteErrorCode =
  /**
   * The database refused the write because of who made it: a client's version
   * that removes content (P5.4). Nothing was written.
   */
  | "not_allowed"
  /** The site or its company is archived (P5.4a): read only until un-archived. */
  | "archived"
  /** The site, version, company or author does not exist in this organisation. */
  | "not_found"
  /**
   * Someone else saved first (or the version the caller edited from is no
   * longer the current one). Nothing was written. The caller reloads and
   * decides; the conflict screen is P4.10.
   */
  | "conflict"
  /** What the caller passed is not valid (the spec, an id, a summary). `issues` says where. */
  | "invalid"
  /**
   * A stored version cannot be opened: it is newer than this code, or does not
   * match the schema. `migrationCode` says which. Not a crash: show it as
   * "this version cannot be opened" and leave the data alone.
   */
  | "unreadable"
  /** The database or the network failed. `cause` holds the error. */
  | "query_failed";

/**
 * Thrown by every function in `site-repository.ts`. `code` says what kind of
 * failure it is; the message is safe to show to a team member.
 */
export class SiteRepositoryError extends Error {
  readonly code: SiteErrorCode;
  /** Schema issues, for `invalid` (when the spec failed validation). */
  readonly issues: readonly z.core.$ZodIssue[];
  /** For `unreadable`: why the stored spec could not be migrated. */
  readonly migrationCode: SpecMigrationErrorCode | undefined;
  /** For `conflict`: the version the caller edited from. */
  readonly baseVersion: number | undefined;
  /** For `conflict`: the version found current, when known. */
  readonly currentVersion: number | undefined;

  constructor(
    code: SiteErrorCode,
    message: string,
    details: {
      issues?: readonly z.core.$ZodIssue[];
      migrationCode?: SpecMigrationErrorCode;
      baseVersion?: number;
      currentVersion?: number;
      cause?: unknown;
    } = {},
  ) {
    super(message, { cause: details.cause });
    this.name = "SiteRepositoryError";
    this.code = code;
    this.issues = details.issues ?? [];
    this.migrationCode = details.migrationCode;
    this.baseVersion = details.baseVersion;
    this.currentVersion = details.currentVersion;
  }
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

/** Any canonical uuid, so a malformed id is refused before a query is made. */
const uuidSchema = z.guid();

const versionNumberSchema = z.number().int().min(1);

/** Same cap as the database (`site_versions_change_summary_length`). */
const changeSummarySchema = z.string().max(500);

/** Throws `invalid` unless `value` passes `schema`. */
export function check<S extends z.ZodType>(
  schema: S,
  value: unknown,
  what: string,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new SiteRepositoryError(
      "invalid",
      `${what} is not valid: ${result.error.issues[0]?.message ?? "unknown problem"}`,
      { issues: result.error.issues },
    );
  }
  return result.data;
}

/** True for an id that cannot exist (not a uuid): treated as "not found", no query. */
export function isNotUuid(id: string): boolean {
  return !uuidSchema.safeParse(id).success;
}

/** An author id that is not a uuid cannot be an auth user: `not_found`, no query. */
export function checkAuthorId(authorId: string): void {
  if (isNotUuid(authorId)) {
    throw new SiteRepositoryError(
      "not_found",
      `Author ${authorId} does not exist`,
    );
  }
}

export const checkVersionNumber = (value: unknown, what: string) =>
  check(versionNumberSchema, value, what);

export const checkChangeSummary = (value: unknown) =>
  check(changeSummarySchema, value, "The change summary");

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Sets the fields the repository owns on a copy of `spec`: `meta.version` (it
 * must equal the row's version, the database rejects a mismatch),
 * `meta.updatedAt` and `meta.updatedBy`, and `meta.id` when `siteId` is given.
 * Whatever the caller put in those fields is replaced.
 *
 * A spec that is not an object with a `meta` object is returned unchanged, so
 * the schema reports it and not this function.
 */
export function stampRevision(
  spec: unknown,
  stamp: {
    version: number;
    authorId: string;
    now: Date;
    siteId?: string;
  },
): unknown {
  if (!isPlainObject(spec) || !isPlainObject(spec.meta)) return spec;
  return {
    ...spec,
    meta: {
      ...spec.meta,
      ...(stamp.siteId === undefined ? {} : { id: stamp.siteId }),
      version: stamp.version,
      updatedAt: stamp.now.toISOString(),
      updatedBy: stamp.authorId,
    },
  };
}

/**
 * Validates a spec about to be written with `siteSpecSchema` and checks it
 * belongs to `siteId` (`meta.id`). Never a partial write: it either returns a
 * valid spec or throws `invalid`.
 */
export function parseForWrite(spec: unknown, siteId: string): SiteSpec {
  const result = siteSpecSchema.safeParse(spec);
  if (!result.success) {
    const first = result.error.issues[0];
    const where = first?.path.length ? ` at ${first.path.join(".")}` : "";
    throw new SiteRepositoryError(
      "invalid",
      `The spec is not valid${where}: ${first?.message ?? "unknown problem"}`,
      { issues: result.error.issues },
    );
  }
  if (result.data.meta.id !== siteId) {
    throw new SiteRepositoryError(
      "invalid",
      `The spec belongs to site "${result.data.meta.id}", not to site "${siteId}" (meta.id)`,
    );
  }
  return result.data;
}

/**
 * The database column type for a spec. A `SiteSpec` is plain JSON (strings,
 * numbers, booleans, arrays, objects), but the generated `Json` type cannot
 * see that through the inferred type, so one cast lives here.
 */
export function toJson(spec: SiteSpec): Json {
  return spec as unknown as Json;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/**
 * Opens a stored spec: `migrateSpec` brings any known older schema version to
 * the current one and validates it. Never `siteSpecSchema.parse` a stored
 * spec directly. A spec that cannot be migrated is `unreadable`, never a crash.
 */
export function readStoredSpec(stored: unknown, label: string): SiteSpec {
  try {
    return migrateSpec(stored);
  } catch (error) {
    if (error instanceof SpecMigrationError) {
      throw new SiteRepositoryError(
        "unreadable",
        `${label} cannot be opened: ${error.message}`,
        { migrationCode: error.code, cause: error },
      );
    }
    throw error;
  }
}

/** Row fields of a stored version, as selected by the repository. */
export interface VersionRow {
  version: number;
  spec: Json;
  author_id: string;
  change_summary: string;
  created_at: string;
}

export function toSiteVersion(row: VersionRow, label: string): SiteVersion {
  return {
    version: row.version,
    spec: readStoredSpec(row.spec, label),
    authorId: row.author_id,
    changeSummary: row.change_summary,
    createdAt: row.created_at,
  };
}

export function toSiteVersionSummary(
  row: Omit<VersionRow, "spec">,
): SiteVersionSummary {
  return {
    version: row.version,
    authorId: row.author_id,
    changeSummary: row.change_summary,
    createdAt: row.created_at,
  };
}

// ---------------------------------------------------------------------------
// Database errors
// ---------------------------------------------------------------------------

/** What `supabase-js` returns as `error`. */
export interface DbError {
  code?: string;
  message: string;
}

/**
 * Maps a database error to a repository error. `what` names the action for
 * the message ("Saving site X").
 *
 * - `23505` (unique violation): `(site_id, version)` or the site id is taken,
 *   so someone else got there first: `conflict`.
 * - `23503` (foreign key): the company, site or author does not exist in this
 *   organisation: `not_found`.
 * - `23514` (check): the database refused the spec or the summary (for
 *   example over 2 MiB): `invalid`.
 * - anything else, including a permission error: `query_failed`.
 */
export function fromDbError(
  error: DbError,
  what: string,
  details: { baseVersion?: number } = {},
): SiteRepositoryError {
  switch (error.code) {
    case "23505":
      return new SiteRepositoryError(
        "conflict",
        `${what} failed: someone else saved first. Reload and try again.`,
        { baseVersion: details.baseVersion, cause: error },
      );
    case "23503": {
      const author = error.message.includes("author");
      return new SiteRepositoryError(
        "not_found",
        `${what} failed: the ${author ? "author" : "company or site"} does not exist in this organisation.`,
        { cause: error },
      );
    }
    case "23001":
      return new SiteRepositoryError(
        "not_allowed",
        `${what} failed: this person is not allowed to remove content.`,
        { cause: error },
      );
    case "55000":
      return new SiteRepositoryError(
        "archived",
        `${what} failed: this site is archived. Un-archive it first.`,
        { cause: error },
      );
    case "23514":
      return new SiteRepositoryError(
        "invalid",
        `${what} failed: the database refused the data (${error.message}).`,
        { cause: error },
      );
    default:
      return new SiteRepositoryError(
        "query_failed",
        `${what} failed: ${error.message}`,
        { cause: error },
      );
  }
}
