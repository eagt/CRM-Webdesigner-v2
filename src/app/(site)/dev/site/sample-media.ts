import type { SiteSpec } from "@/spec";

/**
 * The fixture's pictures sit on a host that does not exist (`*.example`) or in
 * `/media`, which has no files, so the editor's sample showed broken images.
 * The editor's sample draws the plain placeholder pictures in `public/media`
 * instead (one per image id, `sample-<id>.svg`). The fixture file is not
 * touched: tests and exports keep its addresses.
 */
const sampleImageIds = new Set([
  "img_icon",
  "img_lena",
  "img_maya",
  "img_og",
  "img_team",
  "img_work_1",
  "img_work_2",
  "img_work_3",
]);

export function withLocalSampleImages(spec: SiteSpec): SiteSpec {
  return {
    ...spec,
    mediaLibrary: spec.mediaLibrary.map((item) =>
      item.kind === "image" && sampleImageIds.has(item.id)
        ? { ...item, url: `/media/sample-${item.id}.svg` }
        : item,
    ),
  };
}
