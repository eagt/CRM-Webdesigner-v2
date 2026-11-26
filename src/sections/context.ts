import type { MediaItem } from "@/spec";
import type { MediaIndex, SectionContext } from "./types";

/** `spec.mediaLibrary` as an id lookup. */
export function indexMedia(mediaLibrary: readonly MediaItem[]): MediaIndex {
  return Object.fromEntries(mediaLibrary.map((item) => [item.id, item]));
}

/** The image with this id, or `undefined` (missing, or a video). */
export function findImage(context: SectionContext, id: string | undefined) {
  const item = id === undefined ? undefined : context.media[id];
  return item?.kind === "image" ? item : undefined;
}

/** The media item (image or video) with this id, or `undefined`. */
export function findMedia(context: SectionContext, id: string | undefined) {
  return id === undefined ? undefined : context.media[id];
}
