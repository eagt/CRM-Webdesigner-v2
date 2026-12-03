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
  type ScrapeErrorKind,
} from "@/scrape";
import type { SiteSpec } from "@/spec";
import type { Database } from "@/types/database.types";
import { checkUpload, FREE_STORAGE_BYTES } from "./limits";
import { buildMediaPath, isOrgPath, MEDIA_BUCKET, publicUrl } from "./paths";
import { orgStorageUsage } from "./uploads";

/**
 * Importing a scraped site's pictures into its media library (P7.4).
 *
 * For each slot P7.3 named (the logo, each hero and about section), the
 * source's pictures are tried in order, at most `maxTriesPerSlot`: fetched
 * with the scraper's limits (`fetchPicture`), checked as an upload is
 * (`checkUpload`, the organisation's file limit, the free 1 GB), stored under
 * the organisation's prefix as uploads are (`buildMediaPath`), added to the
 * library with the licence note "Imported from source: <address>", and set in
 * the slot. A picture that fails is skipped and reported; the import goes on.
 *
 * Alt text: the source's own when it says something; for the logo, the
 * site's name; else written by the AI from the section's text (one call for
 * all; it does not see the pictures). If the AI is not set up or fails, the
 * section's heading is used and a warning says to check it.
 *
 * Library code: no route or screen calls it until P7.8 (address checks). The
 * caller gives the store (`supabaseMediaStore` with the actor's client, so
 * the storage policies apply), the organisation's file limit, `fetch` and the
 * AI client, and saves the returned spec. Files stored before a failed save
 * stay in storage (P7.7 handles failures of the whole import).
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
  publicUrl(path: string): string;
}

/** The media bucket, written with `db`'s rights (a signed-in person's client: the storage policies decide). */
export function supabaseMediaStore(
  db: SupabaseClient<Database>,
  organisationId: string,
  apiUrl: string,
): MediaStore {
  return {
    used: () => orgStorageUsage(db, organisationId),
    async put(path, bytes, contentType) {
      if (!isOrgPath(organisationId, path)) return false;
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
    publicUrl: (path) => publicUrl(apiUrl, path),
  };
}

export const DEFAULT_MAX_TRIES_PER_SLOT = 3;
/** The whole import's fetching time; the crawl has its own 60 s (P7.1). */
export const DEFAULT_IMPORT_TIME_BUDGET_MS = 45_000;

export interface ImportMediaOptions {
  organisationId: string;
  store: MediaStore;
  /** Per file, in bytes: `uploadLimitBytes` of the organisation's setting. */
  limitBytes: number;
  fetch: typeof globalThis.fetch;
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
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0, calls: 0 };
  const targets = pictureTargets(options.spec, options.pictures, options.logo);
  if (targets.length === 0) {
    return {
      spec: options.spec,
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
      fileName: fileWords(src) || "picture",
      contentType: picture.type,
      unique: unique(),
    });
    if (!path) return { ok: false, reason: "store-failed" };
    let written = false;
    try {
      written = await options.store.put(path, picture.bytes, picture.type);
    } catch {
      written = false;
    }
    if (!written) return { ok: false, reason: "store-failed" };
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
          section: around.section as "hero" | "about",
          heading: around.heading,
          ...(around.text ? { text: around.text } : {}),
          ...(words ? { fileWords: words } : {}),
        },
      });
    }
  }

  const warnings: string[] = [];
  let written: Record<string, string> = {};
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
      written = result.alts;
      addUsage(usage, result.usage);
    } catch (error) {
      if (error instanceof AiGenerationError) addUsage(usage, error.usage);
    }
  }
  let fallbacks = 0;
  for (const { index, context } of pending) {
    const alt = written[context.key];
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
