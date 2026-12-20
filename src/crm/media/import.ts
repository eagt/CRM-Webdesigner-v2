import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AiGenerationError,
  attachImportedMedia,
  fileWords,
  generateAltText,
  pictureTargets,
  sourceAlt,
  targetText,
  type AltContext,
  type ClaudeClient,
  type ImportedImage,
  type MediaTarget,
  type SectionPictures,
  type TokenUsage,
} from "@/ai";
import {
  DEFAULT_PICTURE_MAX_BYTES,
  fetchPicture,
  ScrapeError,
  type ScrapedImage,
  type Resolver,
  type ScrapeErrorKind,
} from "@/scrape";
import type { SiteSpec } from "@/spec";
import type { Database } from "@/types/database.types";
import { checkUpload, FREE_STORAGE_BYTES } from "./limits";
import {
  buildMediaPath,
  isCompanyPath,
  MEDIA_BUCKET,
  publicUrl,
} from "./paths";
import { orgStorageUsage } from "./uploads";

/**
 * Importing a scraped site's pictures into its media library (P7.4).
 *
 * For each slot P7.3 named (the logo, each hero and about section), the
 * source's pictures are tried in order, at most `maxTriesPerSlot`: fetched
 * with the scraper's limits (`fetchPicture`), checked as an upload is
 * (`checkUpload`, the organisation's file limit, the free 1 GB), stored under
 * the company's prefix as uploads are (`buildMediaPath`), added to the
 * library with the licence note "Imported from source: <address>", and set in
 * the slot. A picture that fails is skipped and reported; the import goes on.
 *
 * Alt text: the source's own when it says something; for the logo, the
 * site's name; else written by the AI from the section's text (one call for
 * all; it does not see the pictures). If the AI is not set up or fails, the
 * section's heading is used and a warning says to check it.
 *
 * Library code: no route or screen calls it yet (P7.10). The caller gives
 * the store (`supabaseMediaStore` with the actor's client, so the storage
 * policies apply), the organisation's file limit and the AI client, and saves
 * the returned spec. Every picture request and redirect hop is checked by the
 * scraper's address guard (P7.8): a picture at a private address is skipped
 * as `unsafe-address`.
 *
 * Files and failures (P7.7): the result lists every file written (`stored`).
 * If the import throws part-way, it removes what it had written, then throws.
 * If the caller's save fails, it calls `discardImportedMedia(store, stored)`,
 * so no file is left that no saved spec points at.
 */

/** Where pictures are written. The seam tests replace. */
export interface MediaStore {
  /** Bytes the organisation already stores. */
  used(): Promise<number>;
  /** Writes a new file; `false` when it was refused. Never overwrites. */
  put(
    path: string,
    bytes: Uint8Array<ArrayBuffer>,
    contentType: string,
  ): Promise<boolean>;
  /**
   * Removes files (P7.7); gives the paths that went. A path the store's
   * policies keep, or that is not there, is left out. May throw.
   */
  remove(paths: readonly string[]): Promise<string[]>;
  publicUrl(path: string): string;
}

/**
 * The media bucket, for one company's files, written with `db`'s rights (a
 * signed-in person's client: the storage policies decide). `usageDb` counts
 * what the organisation stores: the server's client, because a person's own
 * client does not see the files of companies they are not on.
 */
export function supabaseMediaStore(
  db: SupabaseClient<Database>,
  organisationId: string,
  companyId: string,
  apiUrl: string,
  usageDb: SupabaseClient<Database>,
): MediaStore {
  return {
    used: () => orgStorageUsage(usageDb, organisationId),
    async put(path, bytes, contentType) {
      if (!isCompanyPath(organisationId, companyId, path)) return false;
      try {
        const body = new Blob([bytes], {
          type: contentType,
        });
        const { error } = await db.storage
          .from(MEDIA_BUCKET)
          .upload(path, body, { contentType, upsert: false });
        return !error;
      } catch {
        return false;
      }
    },
    async remove(paths) {
      const own = paths.filter((path) =>
        isCompanyPath(organisationId, companyId, path),
      );
      if (own.length === 0) return [];
      const { data, error } = await db.storage.from(MEDIA_BUCKET).remove(own);
      if (error) throw error;
      const gone = new Set((data ?? []).map((file) => file.name));
      return own.filter((path) => gone.has(path));
    },
    publicUrl: (path) => publicUrl(apiUrl, path),
  };
}

export const DEFAULT_MAX_TRIES_PER_SLOT = 3;
/** The whole import's fetching time; the crawl has its own 60 s (P7.1). */
export const DEFAULT_IMPORT_TIME_BUDGET_MS = 45_000;

export interface ImportMediaOptions {
  organisationId: string;
  /** The company the site will belong to: the files go under it. */
  companyId: string;
  store: MediaStore;
  /** Per file, in bytes: `uploadLimitBytes` of the organisation's setting. */
  limitBytes: number;
  /**
   * Leave both out in the app: pictures are then fetched through the
   * scraper's guarded, pinned fetch (P7.8). Tests pass a fake `fetch` with a
   * fake `resolve`.
   */
  fetch?: typeof globalThis.fetch;
  resolve?: Resolver;
  /** `null` when the AI is not set up: missing alt text comes from the heading. */
  ai: {
    client: ClaudeClient;
    model?: string;
    maxRepairs?: number;
    maxRetries?: number;
    retryDelayMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } | null;
  /** The spec P7.3 built (`mapScrapedSite`). */
  spec: SiteSpec;
  pictures: readonly SectionPictures[];
  logo: ScrapedImage | null;
  maxTriesPerSlot?: number;
  timeBudgetMs?: number;
  pictureTimeoutMs?: number;
  /** Per picture, before the organisation's limit. Default 5 MB. */
  pictureMaxBytes?: number;
  now?: () => number;
  /** A unique folder per file (a UUID). */
  unique?: () => string;
}

export type MediaSkipReason =
  ScrapeErrorKind | "storage-full" | "store-failed" | "time-budget";

export interface SkippedPicture {
  src: string;
  target: MediaTarget;
  reason: MediaSkipReason;
}

export type AltFrom = "source" | "site-name" | "ai" | "heading";

export interface ImportedMediaItem {
  id: string;
  src: string;
  targets: MediaTarget[];
  altFrom: AltFrom;
}

export interface MediaImportResult {
  spec: SiteSpec;
  /** Every file written, as store paths: what a failed save must remove (P7.7). */
  stored: string[];
  imported: ImportedMediaItem[];
  skipped: SkippedPicture[];
  /** Tokens of the alt text call, for the cost log. */
  usage: TokenUsage;
  /** Plain sentences for the team. */
  warnings: string[];
}

interface Stored {
  src: string;
  sourceAlt: string;
  url: string;
  width: number;
  height: number;
  targets: MediaTarget[];
}

type Attempt =
  | { ok: true; url: string; width: number; height: number; size: number }
  | { ok: false; reason: MediaSkipReason };

export async function importScrapedMedia(
  options: ImportMediaOptions,
): Promise<MediaImportResult> {
  const written: string[] = [];
  try {
    return await importInto(options, written);
  } catch (error) {
    await discardImportedMedia(options.store, written);
    throw error;
  }
}

/** The import itself; each file written is added to `written` at once. */
async function importInto(
  options: ImportMediaOptions,
  written: string[],
): Promise<MediaImportResult> {
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0, calls: 0 };
  const targets = pictureTargets(options.spec, options.pictures, options.logo);
  if (targets.length === 0) {
    return {
      spec: options.spec,
      stored: [],
      imported: [],
      skipped: [],
      usage,
      warnings: [],
    };
  }

  const now = options.now ?? Date.now;
  const start = now();
  const budget = options.timeBudgetMs ?? DEFAULT_IMPORT_TIME_BUDGET_MS;
  const maxTries = options.maxTriesPerSlot ?? DEFAULT_MAX_TRIES_PER_SLOT;
  const unique = options.unique ?? randomUUID;
  const maxBytes = Math.min(
    options.limitBytes,
    options.pictureMaxBytes ?? DEFAULT_PICTURE_MAX_BYTES,
  );

  /** Bytes stored so far; `null` when the store could not say. */
  const quota: { used: number | null } = { used: null };
  try {
    quota.used = await options.store.used();
  } catch {
    quota.used = null;
  }

  async function attempt(src: string): Promise<Attempt> {
    let picture;
    try {
      picture = await fetchPicture(src, {
        fetch: options.fetch,
        resolve: options.resolve,
        maxBytes,
        ...(options.pictureTimeoutMs === undefined
          ? {}
          : { timeoutMs: options.pictureTimeoutMs }),
      });
    } catch (error) {
      return {
        ok: false,
        reason: error instanceof ScrapeError ? error.kind : "network",
      };
    }
    const size = picture.bytes.byteLength;
    const check = checkUpload(
      { size, type: picture.type },
      "image",
      options.limitBytes,
    );
    if (!check.ok) {
      return {
        ok: false,
        reason: check.reason === "too-large" ? "too-large" : "not-image",
      };
    }
    if (quota.used === null) return { ok: false, reason: "store-failed" };
    if (quota.used + size > FREE_STORAGE_BYTES) {
      return { ok: false, reason: "storage-full" };
    }
    const path = buildMediaPath({
      organisationId: options.organisationId,
      companyId: options.companyId,
      fileName: fileWords(src) || "picture",
      contentType: picture.type,
      unique: unique(),
    });
    if (!path) return { ok: false, reason: "store-failed" };
    let stored = false;
    try {
      stored = await options.store.put(path, picture.bytes, picture.type);
    } catch {
      stored = false;
    }
    if (!stored) return { ok: false, reason: "store-failed" };
    written.push(path);
    quota.used += size;
    return {
      ok: true,
      url: options.store.publicUrl(path),
      width: picture.width,
      height: picture.height,
      size,
    };
  }

  const stored = new Map<string, Stored>();
  const failed = new Set<string>();
  const skipped: SkippedPicture[] = [];

  for (const { target, images } of targets) {
    let tries = 0;
    for (const image of images) {
      const known = stored.get(image.src);
      if (known) {
        known.targets.push(target);
        break;
      }
      if (failed.has(image.src)) continue;
      if (tries >= maxTries) break;
      if (now() - start >= budget) {
        skipped.push({ src: image.src, target, reason: "time-budget" });
        break;
      }
      tries += 1;
      const outcome = await attempt(image.src);
      if (!outcome.ok) {
        failed.add(image.src);
        skipped.push({ src: image.src, target, reason: outcome.reason });
        continue;
      }
      stored.set(image.src, {
        src: image.src,
        sourceAlt: image.alt,
        url: outcome.url,
        width: outcome.width,
        height: outcome.height,
        targets: [target],
      });
      break;
    }
  }

  // Alt text: the source's, the site's name for the logo, else the AI's.
  const entries = [...stored.values()];
  const alts: { alt: string; from: AltFrom }[] = [];
  const pending: { index: number; context: AltContext }[] = [];
  for (const [index, entry] of entries.entries()) {
    const own = sourceAlt(entry.sourceAlt);
    const first = entry.targets[0]!;
    if (own) {
      alts[index] = { alt: own, from: "source" };
    } else if (first.kind === "logo") {
      alts[index] = { alt: options.spec.meta.name, from: "site-name" };
    } else {
      const around = targetText(options.spec, first);
      const words = fileWords(entry.src);
      pending.push({
        index,
        context: {
          key: `image${pending.length + 1}`,
          section: around.section as "hero" | "about" | "gallery",
          heading: around.heading,
          ...(around.text ? { text: around.text } : {}),
          ...(words ? { fileWords: words } : {}),
        },
      });
    }
  }

  const warnings: string[] = [];
  let aiAlts: Record<string, string> = {};
  if (pending.length > 0 && options.ai) {
    const { client, ...rest } = options.ai;
    try {
      const result = await generateAltText({
        client,
        items: pending.map((p) => p.context),
        site: {
          name: options.spec.meta.name,
          language: options.spec.meta.language,
        },
        ...rest,
      });
      aiAlts = result.alts;
      addUsage(usage, result.usage);
    } catch (error) {
      if (error instanceof AiGenerationError) addUsage(usage, error.usage);
    }
  }
  let fallbacks = 0;
  for (const { index, context } of pending) {
    const alt = aiAlts[context.key];
    if (alt) {
      alts[index] = { alt, from: "ai" };
    } else {
      alts[index] = { alt: context.heading, from: "heading" };
      fallbacks += 1;
    }
  }
  if (fallbacks > 0) {
    warnings.push(
      fallbacks === 1
        ? "One imported picture has its section's heading as alt text, because it could not be written. Check it in the editor."
        : `${fallbacks} imported pictures have their section's heading as alt text, because it could not be written. Check them in the editor.`,
    );
  }

  const images: ImportedImage[] = entries.map((entry, index) => ({
    src: entry.src,
    url: entry.url,
    width: entry.width,
    height: entry.height,
    alt: alts[index]!.alt,
    targets: entry.targets,
  }));
  const attached = attachImportedMedia(options.spec, images);
  return {
    spec: attached.spec,
    stored: [...written],
    imported: entries.map((entry, index) => ({
      id: attached.ids[index]!,
      src: entry.src,
      targets: entry.targets,
      altFrom: alts[index]!.from,
    })),
    skipped,
    usage,
    warnings,
  };
}

function addUsage(total: TokenUsage, more: TokenUsage): void {
  total.inputTokens += more.inputTokens;
  total.outputTokens += more.outputTokens;
  total.calls += more.calls;
}

/**
 * Removes the files an import stored (P7.7), for a save that failed. Never
 * throws: what could not be removed is listed in `left` (for the log), and
 * still counts against the organisation's storage.
 */
export async function discardImportedMedia(
  store: MediaStore,
  paths: readonly string[],
): Promise<{ removed: string[]; left: string[] }> {
  if (paths.length === 0) return { removed: [], left: [] };
  let removed: string[] = [];
  try {
    const gone = new Set(await store.remove(paths));
    removed = paths.filter((path) => gone.has(path));
  } catch {
    removed = [];
  }
  const went = new Set(removed);
  return { removed, left: paths.filter((path) => !went.has(path)) };
}
