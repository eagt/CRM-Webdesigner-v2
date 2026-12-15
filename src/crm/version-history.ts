import { z } from "zod";
import type { SiteSpec } from "@/spec";
import type { GenerationActor } from "./generation/actor";
import { canRestore, loadSaveRights } from "./save-permission";
import { getVersion, listVersions, restoreVersion } from "./site-repository";
import { SiteRepositoryError, type SiteVersionSummary } from "./sites";

/**
 * The version history from the editor (P4.8): the server half, as plain
 * functions that take the actor (tested without a request); the server actions
 * in `version-history-actions.ts` resolve the actor and call them.
 *
 * Organisation and author come from the actor, never the request. History is
 * append-only: nothing here updates or deletes a version. Restoring writes a
 * new one. Every function returns an outcome and never throws.
 */

/** Versions per page of the history list. */
export const HISTORY_PAGE_SIZE = 20;

export type HistoryFailure =
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "not-found" }
  | { ok: false; reason: "not-allowed" }
  | { ok: false; reason: "signed-out" }
  | { ok: false; reason: "conflict"; currentVersion: number | null }
  | { ok: false; reason: "failed" };

/** One line of the history: no spec, no author id (names arrive with accounts, P5). */
export interface HistoryEntry {
  version: number;
  summary: string;
  createdAt: string;
}

export type ListOutcome =
  { ok: true; entries: HistoryEntry[]; hasMore: boolean } | HistoryFailure;

export type CompareOutcome =
  | {
      ok: true;
      version: number;
      spec: SiteSpec;
      /** The version before it, or `null` for version 1. */
      previous: { version: number; spec: SiteSpec } | null;
    }
  | HistoryFailure;

export type RestoreOutcome =
  { ok: true; version: number; spec: SiteSpec } | HistoryFailure;

const idSchema = z.uuid();
const versionSchema = z.number().int().min(1);

const listSchema = z.object({
  siteId: idSchema,
  before: versionSchema.optional(),
});
const compareSchema = z.object({ siteId: idSchema, version: versionSchema });
const restoreSchema = z.object({
  siteId: idSchema,
  version: versionSchema,
  baseVersion: versionSchema,
});

function toEntry(row: SiteVersionSummary): HistoryEntry {
  return {
    version: row.version,
    summary: row.changeSummary,
    createdAt: row.createdAt,
  };
}

function failure(error: unknown): HistoryFailure {
  if (error instanceof SiteRepositoryError) {
    if (error.code === "not_found") return { ok: false, reason: "not-found" };
    if (error.code === "conflict") {
      return {
        ok: false,
        reason: "conflict",
        currentVersion: error.currentVersion ?? null,
      };
    }
    if (error.code === "invalid") return { ok: false, reason: "invalid" };
  }
  return { ok: false, reason: "failed" };
}

/**
 * May this person see the site's history (P5.5)? An administrator, or a team
 * member or client assigned to its project. A site that is not found is left to
 * the read, which says `not-found`.
 */
async function mayView(
  actor: GenerationActor,
  siteId: string,
): Promise<"yes" | "no" | "missing"> {
  const loaded = await loadSaveRights(actor.db, {
    organisationId: actor.organisationId,
    siteId,
    userId: actor.authorId,
  });
  // Not in this organisation, or archived (the site or its company).
  if (loaded.kind === "no-site") return "missing";
  if (loaded.kind === "no-member") return "no";
  return loaded.rights.role === "admin" || loaded.rights.assigned
    ? "yes"
    : "no";
}

/** A page of the history, newest first; `before` is the lowest version already shown. */
export async function listHistoryFor(
  actor: GenerationActor,
  request: unknown,
): Promise<ListOutcome> {
  const parsed = listSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  try {
    const may = await mayView(actor, parsed.data.siteId);
    if (may === "missing") return { ok: false, reason: "not-found" };
    if (may === "no") return { ok: false, reason: "not-allowed" };
    // One more than a page, to know whether there is another page.
    const rows = await listVersions(actor.db, {
      organisationId: actor.organisationId,
      siteId: parsed.data.siteId,
      before: parsed.data.before,
      limit: HISTORY_PAGE_SIZE + 1,
    });
    return {
      ok: true,
      entries: rows.slice(0, HISTORY_PAGE_SIZE).map(toEntry),
      hasMore: rows.length > HISTORY_PAGE_SIZE,
    };
  } catch (error) {
    return failure(error);
  }
}

/** A version's spec and the one before it, for the diff view. */
export async function compareVersionFor(
  actor: GenerationActor,
  request: unknown,
): Promise<CompareOutcome> {
  const parsed = compareSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { siteId, version } = parsed.data;
  const at = (n: number) =>
    getVersion(actor.db, {
      organisationId: actor.organisationId,
      siteId,
      version: n,
    });
  try {
    const may = await mayView(actor, siteId);
    if (may === "missing") return { ok: false, reason: "not-found" };
    if (may === "no") return { ok: false, reason: "not-allowed" };
    const [current, previous] = await Promise.all([
      at(version),
      version > 1 ? at(version - 1) : Promise.resolve(null),
    ]);
    return {
      ok: true,
      version,
      spec: current.spec,
      previous: previous
        ? { version: previous.version, spec: previous.spec }
        : null,
    };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Restores `version` as a new version on top of `baseVersion`: refused with
 * `conflict` (nothing written) when the site has moved on since the editor
 * loaded. Returns the new version's number and spec so the editor can adopt it.
 */
export async function restoreVersionFor(
  actor: GenerationActor,
  request: unknown,
): Promise<RestoreOutcome> {
  const parsed = restoreSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  try {
    // Restoring is its own right (P5.5): an administrator, or a team member on
    // the project who was given it.
    const loaded = await loadSaveRights(actor.db, {
      organisationId: actor.organisationId,
      siteId: parsed.data.siteId,
      userId: actor.authorId,
    });
    if (loaded.kind === "no-site") return { ok: false, reason: "not-found" };
    if (loaded.kind === "no-member" || !canRestore(loaded.rights)) {
      return { ok: false, reason: "not-allowed" };
    }
    const saved = await restoreVersion(actor.db, {
      organisationId: actor.organisationId,
      siteId: parsed.data.siteId,
      version: parsed.data.version,
      baseVersion: parsed.data.baseVersion,
      authorId: actor.authorId,
    });
    return { ok: true, version: saved.version, spec: saved.spec };
  } catch (error) {
    return failure(error);
  }
}
