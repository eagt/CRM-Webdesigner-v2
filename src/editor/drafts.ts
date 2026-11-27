import { siteSpecSchema, type SiteSpec } from "@/spec";

/**
 * Autosaved drafts (P4.7). A draft is NOT a version: it is the team's
 * unsaved work, kept on this device so a reload or a crashed tab does not
 * lose it. It is never history and never shared.
 *
 * Where: the browser's `localStorage`, one entry per site. See the P4.7
 * decisions in `docs/tasks.md` for why (no sign-in yet, nothing in the
 * database to grow, free by construction). The storage is passed in, so tests
 * use a fake and a host with no storage passes `null`.
 *
 * Everything read back is untrusted: it is parsed with `siteSpecSchema`
 * before use, and anything else is treated as no draft.
 */

/** The part of `Storage` the drafts use. */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** A draft as stored. */
export interface Draft {
  siteId: string;
  /** The saved version the draft was started from. */
  baseVersion: number;
  /** When it was kept (ISO). */
  keptAt: string;
  spec: SiteSpec;
}

const PREFIX = "webdesigner-crm:draft:";
const FORMAT = 1;

export const draftKey = (siteId: string) => `${PREFIX}${siteId}`;

/** What `readDraft` found. */
export type DraftRead = { kind: "none" } | { kind: "found"; draft: Draft };

/** The stored text of a site's draft, or `null` (none, or the storage refused). Never throws. */
export function readDraftText(
  storage: DraftStorage,
  siteId: string,
): string | null {
  try {
    return storage.getItem(draftKey(siteId));
  } catch {
    return null;
  }
}

/** The draft kept for a site, or none (missing, not JSON, wrong site, not a valid spec). */
export function readDraft(storage: DraftStorage, siteId: string): DraftRead {
  return parseDraft(readDraftText(storage, siteId), siteId);
}

/** Turns stored text into a draft. Everything in it is untrusted. */
export function parseDraft(raw: string | null, siteId: string): DraftRead {
  if (raw === null) return { kind: "none" };
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return { kind: "none" };
    const entry = value as Record<string, unknown>;
    if (entry.format !== FORMAT || entry.siteId !== siteId) {
      return { kind: "none" };
    }
    const { baseVersion, keptAt } = entry;
    if (
      typeof baseVersion !== "number" ||
      !Number.isInteger(baseVersion) ||
      baseVersion < 1 ||
      typeof keptAt !== "string"
    ) {
      return { kind: "none" };
    }
    const parsed = siteSpecSchema.safeParse(entry.spec);
    if (!parsed.success || parsed.data.meta.id !== siteId) {
      return { kind: "none" };
    }
    return {
      kind: "found",
      draft: { siteId, baseVersion, keptAt, spec: parsed.data },
    };
  } catch {
    return { kind: "none" };
  }
}

/** Keeps a draft. `false` when the browser refused (private mode, quota). Never throws. */
export function writeDraft(
  storage: DraftStorage,
  draft: Omit<Draft, "keptAt"> & { keptAt?: string },
): boolean {
  try {
    storage.setItem(
      draftKey(draft.siteId),
      JSON.stringify({
        format: FORMAT,
        siteId: draft.siteId,
        baseVersion: draft.baseVersion,
        keptAt: draft.keptAt ?? new Date().toISOString(),
        spec: draft.spec,
      }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Forgets the draft of a site. Never throws. */
export function clearDraft(storage: DraftStorage, siteId: string): void {
  try {
    storage.removeItem(draftKey(siteId));
  } catch {
    // Nothing to do: if the storage is unusable there is nothing kept either.
  }
}

/** Can this draft be applied to the version the site is at now? */
export const draftIsCurrent = (draft: Draft, currentVersion: number) =>
  draft.baseVersion === currentVersion;

/**
 * Do two specs say the same thing? `meta` is ignored: the repository stamps
 * it on every save (version, time, author), so a saved spec and the draft it
 * came from differ there alone.
 */
export function sameContent(a: SiteSpec, b: SiteSpec): boolean {
  if (a === b) return true;
  return (
    JSON.stringify({ ...a, meta: null }) ===
    JSON.stringify({ ...b, meta: null })
  );
}
