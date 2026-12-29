import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { MEDIA_BUCKET, isOrgPath, orgPrefix } from "./media/paths";

type Db = SupabaseClient<Database>;

/**
 * Removing uploaded fonts nothing uses (X.20). A font is stored when it is
 * uploaded, before "Save Version", so an abandoned or undone draft leaves a
 * file no version names.
 *
 * A font file is deleted only when ALL of these hold:
 * - it is under this organisation's own prefix (a valid name of the
 *   organisation, never another's);
 * - it is a `.woff2` (images, video and captions are never touched);
 * - it is older than `FONT_GRACE_MS`. Drafts live in the browser (P4.7), where
 *   the server cannot see them, so age is the only guard for unsaved work;
 * - no saved version of the organisation names it, whichever version, however
 *   old, published or not. A mention anywhere in the stored spec counts, so
 *   a spec from an older schema version is protected too.
 *
 * Nothing is deleted at once. An orphan is first MOVED to the organisation's
 * `fonts-trash/` folder, the versions saved since the sweep began are read
 * again, and any font a version now names is moved back. Files stay in the
 * trash for `TRASH_MS`, then are removed. A save that names a font calls
 * `ensureFontFiles` before and after it writes the version: it moves a
 * trashed font back, and refuses the save if the file cannot be had. Because
 * the move comes before the sweep's re-read and the save's check comes after
 * its write, whichever order a sweep and a save run in, one of them sees the
 * other: a version never names a missing file. The one case left is a draft
 * that stays unsaved past the grace period AND the trash period together
 * (37 days): the file is gone and the save is refused, so the font is
 * uploaded again.
 */

export const FONT_GRACE_MS = 30 * 24 * 60 * 60 * 1000;
/** How long a removed font waits in the trash before it is deleted. */
export const TRASH_MS = 7 * 24 * 60 * 60 * 1000;
const TRASH_FOLDER = "fonts-trash";

const PAGE = 25;
const LIST_PAGE = 100;
/** `company/<id>/<unique>/font.woff2` is the deepest name under the organisation. */
const MAX_DEPTH = 3;
const MAX_FILES = 5000;

export interface SweepResult {
  /** Storage paths taken out of use (moved to the trash). */
  deleted: string[];
  /** Files in the trash that were old enough and are now gone for good. */
  purged: number;
  /** Old font files kept because a version names them. */
  kept: number;
}

interface Candidate {
  path: string;
}

async function oldFonts(
  db: Db,
  organisationId: string,
  cutoff: number,
): Promise<Candidate[]> {
  const prefix = orgPrefix(organisationId);
  if (!prefix) return [];
  const bucket = db.storage.from(MEDIA_BUCKET);
  const found: Candidate[] = [];
  async function under(folder: string, depth: number): Promise<void> {
    for (let offset = 0; offset < MAX_FILES; offset += LIST_PAGE) {
      const { data, error } = await bucket.list(folder, {
        limit: LIST_PAGE,
        offset,
      });
      if (error) throw new Error("listing failed");
      if (!data || data.length === 0) return;
      for (const entry of data) {
        const path = `${folder}/${entry.name}`;
        if (entry.id) {
          const created = Date.parse(entry.created_at ?? "");
          if (
            entry.name.toLowerCase().endsWith(".woff2") &&
            isOrgPath(organisationId, path) &&
            Number.isFinite(created) &&
            created < cutoff
          )
            found.push({ path });
        } else if (depth < MAX_DEPTH && entry.name !== TRASH_FOLDER) {
          await under(path, depth + 1);
        }
      }
      if (data.length < LIST_PAGE) return;
    }
  }
  await under(prefix.slice(0, -1), 0);
  return found;
}

/** Paths from `paths` that appear anywhere in the stored specs of the organisation (optionally only versions made since `since`). */
async function namedByVersions(
  db: Db,
  organisationId: string,
  paths: Set<string>,
  since?: string,
): Promise<Set<string>> {
  const named = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    let query = db
      .from("site_versions")
      .select("id, spec")
      .eq("organisation_id", organisationId)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (since) query = query.gte("created_at", since);
    const { data, error } = await query;
    if (error) throw new Error("reading versions failed");
    for (const row of data) {
      const text = JSON.stringify(row.spec);
      for (const path of paths) if (text.includes(path)) named.add(path);
    }
    if (data.length < PAGE) return named;
  }
}

const trashFolder = (organisationId: string) =>
  `org/${organisationId}/${TRASH_FOLDER}`;

/** The trash name of a font: when it was removed, then its own name with `/` as `_`. */
function trashName(organisationId: string, path: string, at: number): string {
  const rest = path.slice(`org/${organisationId}/`.length).replaceAll("/", "_");
  return `${trashFolder(organisationId)}/${at}_${rest}`;
}

const restOf = (organisationId: string, path: string) =>
  path.slice(`org/${organisationId}/`.length).replaceAll("/", "_");

/** Trash entries of the organisation: their stored name and when they were trashed. */
async function trashed(
  db: Db,
  organisationId: string,
  search?: string,
): Promise<{ name: string; at: number }[]> {
  const folder = trashFolder(organisationId);
  const found: { name: string; at: number }[] = [];
  for (let offset = 0; offset < MAX_FILES; offset += LIST_PAGE) {
    const { data, error } = await db.storage
      .from(MEDIA_BUCKET)
      .list(folder, { limit: LIST_PAGE, offset });
    if (error) throw new Error("listing the trash failed");
    for (const entry of data ?? []) {
      const match = /^(\d{10,16})_(.+)$/.exec(entry.name);
      if (entry.id && match && (!search || match[2] === search)) {
        found.push({ name: `${folder}/${entry.name}`, at: Number(match[1]) });
      }
    }
    if (!data || data.length < LIST_PAGE) break;
  }
  return found;
}

/** `exists` answers `data: false` WITH an error for a missing file; a thrown error (storage down) counts as "not there". */
async function has(
  bucket: ReturnType<Db["storage"]["from"]>,
  path: string,
): Promise<boolean> {
  try {
    return (await bucket.exists(path)).data === true;
  } catch {
    return false;
  }
}

/**
 * True when every font file exists, moving one back out of the trash when it
 * is there. False when a file is gone for good. Called by a save before and
 * after it writes a version (see the header).
 */
export async function ensureFontFiles(
  db: Db,
  organisationId: string,
  paths: Iterable<string>,
): Promise<boolean> {
  const bucket = db.storage.from(MEDIA_BUCKET);
  for (const path of paths) {
    if (!isOrgPath(organisationId, path)) return false;
    if (await has(bucket, path)) continue;
    const [entry] = await trashed(
      db,
      organisationId,
      restOf(organisationId, path),
    );
    if (!entry) return false;
    const { error } = await bucket.move(entry.name, path);
    if (error && !(await has(bucket, path))) return false;
  }
  return true;
}

/**
 * Take the organisation's unused, old font files out of use, and delete what
 * has waited long enough in the trash. Safe to run twice at once (a file
 * another sweep moved is skipped). A failed read stops the sweep before
 * anything is moved.
 */
export async function sweepOrphanedFonts(
  db: Db,
  organisationId: string,
  options: { now?: number } = {},
): Promise<SweepResult> {
  const now = options.now ?? Date.now();
  const none: SweepResult = { deleted: [], purged: 0, kept: 0 };
  if (!orgPrefix(organisationId)) return none;
  const bucket = db.storage.from(MEDIA_BUCKET);
  const started = new Date().toISOString();
  const old = await oldFonts(db, organisationId, now - FONT_GRACE_MS);
  const all = new Set(old.map((c) => c.path));
  const named = all.size
    ? await namedByVersions(db, organisationId, all)
    : new Set<string>();
  const moved: string[] = [];
  for (const path of all) {
    if (named.has(path) || !isOrgPath(organisationId, path)) continue;
    const { error } = await bucket.move(
      path,
      trashName(organisationId, path, now),
    );
    if (!error) moved.push(path);
  }
  if (moved.length > 0) {
    // A version saved while the first read ran: put its fonts back.
    const late = await namedByVersions(
      db,
      organisationId,
      new Set(moved),
      started,
    );
    for (const path of late) {
      if (await ensureFontFiles(db, organisationId, [path])) {
        moved.splice(moved.indexOf(path), 1);
      }
    }
  }
  const stale = (await trashed(db, organisationId))
    .filter((entry) => entry.at < now - TRASH_MS)
    .map((entry) => entry.name);
  if (stale.length > 0) {
    const { error } = await bucket.remove(stale);
    if (error) throw new Error("removing failed");
  }
  return {
    deleted: moved,
    purged: stale.length,
    kept: all.size - moved.length,
  };
}
