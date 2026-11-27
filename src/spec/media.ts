import { z } from "zod";
import {
  httpUrlSchema,
  idSchema,
  languageTagSchema,
  mediaIdSchema,
  urlOrPathSchema,
} from "./primitives";

/**
 * Media library entries: images and videos. `kind` tells them apart, and what
 * a slot accepts is checked in `siteSpecSchema` (an `og:image` must be an
 * image, a hero visual may be either).
 *
 * Where a video lives decides what an export does with it (P9):
 * - `upload`: a file in our storage. The export copies it into the package.
 * - `url`: a file the client hosts elsewhere. The export keeps the link.
 * - `youtube`, `vimeo`: an embed. Only the provider's video id is stored, never
 *   a raw URL, so the renderer builds the embed address from a fixed template
 *   and an arbitrary iframe address can never get into a site. The export keeps
 *   the embed; it keeps working as long as the video stays on the provider.
 */

/** Credit or licence note, e.g. "Photo by A. Smith, CC BY 4.0". */
const licenceNoteSchema = z.string().min(1);

/**
 * A smaller copy of an image, for `srcset` (P4.4). The original stays in
 * `url`; the browser picks the best fit. Optional and additive: an image with
 * none is drawn as before.
 */
export const imageVariantSchema = z.strictObject({
  url: urlOrPathSchema,
  width: z.number().int().min(1),
});

export const imageItemSchema = z.strictObject({
  id: idSchema,
  kind: z.literal("image"),
  url: urlOrPathSchema,
  /** Required (P4.4). */
  alt: z.string().min(1),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  /** Smaller copies, each with its own width (at most 6, widths unique). */
  variants: z
    .array(imageVariantSchema)
    .max(6)
    .refine(
      (list) => new Set(list.map((v) => v.width)).size === list.length,
      "Each variant needs its own width",
    )
    .optional(),
  licenceNote: licenceNoteSchema.optional(),
});

const videoMimeTypeSchema = z.enum(["video/mp4", "video/webm"]);

const videoSourceSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("upload"),
    url: urlOrPathSchema,
    mimeType: videoMimeTypeSchema,
  }),
  z.strictObject({
    type: z.literal("url"),
    url: httpUrlSchema,
    mimeType: videoMimeTypeSchema,
  }),
  z.strictObject({
    type: z.literal("youtube"),
    videoId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{11}$/, "Use the 11-character YouTube id"),
  }),
  z.strictObject({
    type: z.literal("vimeo"),
    videoId: z.string().regex(/^\d{1,12}$/, "Use the numeric Vimeo id"),
  }),
]);

export const videoItemSchema = z.strictObject({
  id: idSchema,
  kind: z.literal("video"),
  source: videoSourceSchema,
  /** Accessible name and fallback text. Required, like `alt` for images. */
  title: z.string().min(1),
  /** An image of the library, shown before the video plays. */
  poster: mediaIdSchema.optional(),
  /**
   * Caption tracks (WebVTT files). Prerecorded video with sound needs captions
   * for WCAG 2.2 AA; the editor and the publish gate enforce it (P4.4, P11.1),
   * because a silent loop legitimately has none.
   */
  captions: z
    .array(
      z.strictObject({ language: languageTagSchema, url: urlOrPathSchema }),
    )
    .optional(),
  /** Known dimensions, so the layout does not jump. Unknown for most embeds. */
  width: z.number().int().min(1).optional(),
  height: z.number().int().min(1).optional(),
  licenceNote: licenceNoteSchema.optional(),
});

export const mediaItemSchema = z.discriminatedUnion("kind", [
  imageItemSchema,
  videoItemSchema,
]);

export type MediaItem = z.infer<typeof mediaItemSchema>;
export type ImageMedia = z.infer<typeof imageItemSchema>;
export type VideoMedia = z.infer<typeof videoItemSchema>;
export type MediaKind = MediaItem["kind"];

/** What a slot accepts: one kind, or either. */
export type MediaAccepts = MediaKind | "any";

// ---------------------------------------------------------------------------
// Pure helpers (P4.4)
// ---------------------------------------------------------------------------

/** Widths of the smaller copies made for an upload of `originalWidth` pixels. */
export const VARIANT_WIDTHS = [480, 960, 1600] as const;

/**
 * Which copies to make: every standard width strictly below the original (a
 * copy as wide as the original adds nothing). A small image gets none.
 */
export function responsiveWidths(originalWidth: number): number[] {
  return VARIANT_WIDTHS.filter((w) => w < originalWidth);
}

/**
 * The `srcset` of an image: its variants plus the original, widest last.
 * `undefined` when there are no variants (a plain `src` is enough).
 */
export function imageSrcSet(item: ImageMedia): string | undefined {
  if (!item.variants || item.variants.length === 0) return undefined;
  const all = [
    ...item.variants.filter((v) => v.width < item.width),
    { url: item.url, width: item.width },
  ].sort((a, b) => a.width - b.width);
  return all.map((v) => `${v.url} ${v.width}w`).join(", ");
}

export type VideoLink =
  { type: "youtube"; videoId: string } | { type: "vimeo"; videoId: string };

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

/**
 * The provider and id of a pasted YouTube or Vimeo address (or a bare id is
 * NOT guessed: it must be a link). Only the id is kept; anything else about
 * the address is dropped. `null` when it is not a recognised link.
 */
export function parseVideoLink(input: string): VideoLink | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  const id11 = /^[A-Za-z0-9_-]{11}$/;
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") {
    return parts[0] && id11.test(parts[0])
      ? { type: "youtube", videoId: parts[0] }
      : null;
  }
  if (YOUTUBE_HOSTS.has(host)) {
    const v = url.searchParams.get("v");
    if (parts[0] === "watch" && v && id11.test(v)) {
      return { type: "youtube", videoId: v };
    }
    if (
      ["embed", "shorts", "live", "v"].includes(parts[0] ?? "") &&
      parts[1] &&
      id11.test(parts[1])
    ) {
      return { type: "youtube", videoId: parts[1] };
    }
    return null;
  }
  if (host === "vimeo.com" || host === "www.vimeo.com") {
    const id = parts.find((p) => /^\d{1,12}$/.test(p));
    return id ? { type: "vimeo", videoId: id } : null;
  }
  if (host === "player.vimeo.com" && parts[0] === "video") {
    return parts[1] && /^\d{1,12}$/.test(parts[1])
      ? { type: "vimeo", videoId: parts[1] }
      : null;
  }
  return null;
}
