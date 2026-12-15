import type { SiteSpec } from "@/spec";

/**
 * The fixture's pictures sit on a host that does not exist (`*.example`) or in
 * `/media`, which has no files, so the editor's sample showed broken images.
 * The editor's sample draws the plain placeholder pictures in `public/media`
 * instead (one per image id, `sample-<id>.svg`). The fixture file is not
 * touched: tests and exports keep its addresses.
 */
export function withLocalSampleImages(spec: SiteSpec): SiteSpec {
  return {
    ...spec,
    mediaLibrary: spec.mediaLibrary.map((item) =>
      item.kind === "image"
        ? { ...item, url: `/media/sample-${item.id}.svg` }
        : item,
    ),
  };
}
