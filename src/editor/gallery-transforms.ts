import { siteSpecSchema, type MediaItem, type SiteSpec } from "@/spec";
import type { EditResult } from "./transforms";

/**
 * The items of a gallery (P8.2b): add from the media library (or a new
 * upload, added to the library in the same edit), caption, move and remove.
 * Galleries are site-wide content: the shell offers these only to someone
 * who may change site-wide content, and Remove only with `delete` (the
 * server checks both, `src/crm/save-permission.ts`). Every result is the
 * whole spec parsed with `siteSpecSchema`, so an unknown media id is refused.
 */

type Item = SiteSpec["galleries"][number]["items"][number];

function withItems(
  spec: SiteSpec,
  galleryId: string,
  change: (items: Item[]) => Item[] | "out-of-range",
  addMedia?: MediaItem,
): EditResult {
  const gallery = spec.galleries.find((g) => g.id === galleryId);
  if (!gallery) return { ok: false, reason: "unknown-gallery" };
  const items = change([...gallery.items]);
  if (items === "out-of-range") return { ok: false, reason: "out-of-range" };
  if (!addMedia && JSON.stringify(items) === JSON.stringify(gallery.items))
    return { ok: false, reason: "unchanged" };
  const parsed = siteSpecSchema.safeParse({
    ...spec,
    mediaLibrary: addMedia
      ? [...spec.mediaLibrary, addMedia]
      : spec.mediaLibrary,
    galleries: spec.galleries.map((g) =>
      g.id === galleryId ? { ...g, items } : g,
    ),
  });
  return parsed.success
    ? { ok: true, spec: parsed.data }
    : { ok: false, reason: "invalid" };
}

const inRange = (items: Item[], index: number) =>
  Number.isInteger(index) && index >= 0 && index < items.length;

/** Add `mediaId` at the end, with no caption. */
export function addGalleryItem(
  spec: SiteSpec,
  galleryId: string,
  mediaId: string,
  addMedia?: MediaItem,
): EditResult {
  return withItems(
    spec,
    galleryId,
    (items) => [...items, { mediaId }],
    addMedia,
  );
}

/** Set the caption of item `index`; blank text removes it. */
export function setGalleryCaption(
  spec: SiteSpec,
  galleryId: string,
  index: number,
  caption: string,
): EditResult {
  return withItems(spec, galleryId, (items) => {
    if (!inRange(items, index)) return "out-of-range";
    const { mediaId } = items[index];
    const text = caption.trim();
    items[index] = text ? { mediaId, caption: caption } : { mediaId };
    return items;
  });
}

/** Move item `from` to position `to` (its place after the move). */
export function moveGalleryItem(
  spec: SiteSpec,
  galleryId: string,
  from: number,
  to: number,
): EditResult {
  return withItems(spec, galleryId, (items) => {
    if (!inRange(items, from) || !inRange(items, to)) return "out-of-range";
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved);
    return items;
  });
}

/** Remove item `index`. The media stays in the library. */
export function removeGalleryItem(
  spec: SiteSpec,
  galleryId: string,
  index: number,
): EditResult {
  return withItems(spec, galleryId, (items) => {
    if (!inRange(items, index)) return "out-of-range";
    items.splice(index, 1);
    return items;
  });
}
