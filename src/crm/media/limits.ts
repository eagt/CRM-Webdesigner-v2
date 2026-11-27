/**
 * Upload limits (P4.4). Checked in the Supabase docs on 2026-11-27:
 * - Free plan: 50 MB per file, cannot be raised
 *   (https://supabase.com/docs/guides/storage/uploads/file-limits);
 * - Free plan: 1 GB storage, 5 GB egress, 5 GB cached egress; image
 *   transformations are not included (https://supabase.com/pricing). What
 *   Free does when a quota is passed is not stated, so the UI warns early.
 */

export const PLATFORM_MAX_UPLOAD_MB = 50;
export const FREE_STORAGE_BYTES = 1024 ** 3;
const MB = 1024 * 1024;

/** Accepted types by kind. SVG is left out on purpose (it can carry script). */
export const IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
] as const;
export const VIDEO_TYPES = ["video/mp4", "video/webm"] as const;
export const CAPTION_TYPES = ["text/vtt"] as const;

/** Caption files are tiny. */
export const MAX_CAPTION_BYTES = 1 * MB;

export type UploadKind = "image" | "video" | "captions";

const TYPES: Record<UploadKind, readonly string[]> = {
  image: IMAGE_TYPES,
  video: VIDEO_TYPES,
  captions: CAPTION_TYPES,
};

/**
 * The most one file may be: the lower of the organisation's `maxUploadMb`
 * and the platform cap, in bytes. A missing or invalid setting uses the cap.
 */
export function uploadLimitBytes(maxUploadMb: number | undefined): number {
  const wanted =
    typeof maxUploadMb === "number" && Number.isFinite(maxUploadMb)
      ? Math.floor(maxUploadMb)
      : PLATFORM_MAX_UPLOAD_MB;
  return Math.max(1, Math.min(wanted, PLATFORM_MAX_UPLOAD_MB)) * MB;
}

export type UploadRefusal = "type" | "empty" | "too-large";

export type UploadCheck =
  { ok: true } | { ok: false; reason: UploadRefusal; limitBytes: number };

/** Is this file allowed for this kind, under the limit? Pure: the server and the form both call it. */
export function checkUpload(
  file: { size: number; type: string },
  kind: UploadKind,
  limitBytes: number,
): UploadCheck {
  const cap = kind === "captions" ? MAX_CAPTION_BYTES : limitBytes;
  if (!TYPES[kind].includes(file.type)) {
    return { ok: false, reason: "type", limitBytes: cap };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, reason: "empty", limitBytes: cap };
  }
  if (file.size > cap)
    return { ok: false, reason: "too-large", limitBytes: cap };
  return { ok: true };
}

export type StorageLevel = "ok" | "warn" | "full";

/** How full the free 1 GB is: a warning from 80%, "full" from 95%. */
export function storageLevel(
  usedBytes: number,
  capBytes: number = FREE_STORAGE_BYTES,
): { level: StorageLevel; percent: number } {
  const percent = Math.min(100, Math.round((usedBytes / capBytes) * 100));
  const level: StorageLevel =
    usedBytes >= capBytes * 0.95
      ? "full"
      : usedBytes >= capBytes * 0.8
        ? "warn"
        : "ok";
  return { level, percent };
}

/** Files over 6 MB are better sent resumably (Supabase's own advice). */
export const RESUMABLE_ABOVE_BYTES = 6 * MB;
