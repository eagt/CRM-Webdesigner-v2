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

export const imageItemSchema = z.strictObject({
  id: idSchema,
  kind: z.literal("image"),
  url: urlOrPathSchema,
  /** Required (P4.4). */
  alt: z.string().min(1),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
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
