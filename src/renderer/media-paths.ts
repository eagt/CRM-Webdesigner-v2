import type { MediaItem, SiteSpec } from "@/spec";
import type { LinkOptions } from "./links";

/**
 * Where the export put each media file (P9.2): the library address as the
 * spec stores it, to the file's path from the site's root (`media/img_team.jpg`,
 * no leading slash). An address that is not in the map is written as it is
 * (a video the client hosts elsewhere, an embed).
 */
export type MediaPaths = Readonly<Record<string, string>>;

/**
 * The address of a copied file from the page with slug `from`: relative to the
 * page's folder for `relative` links (`media/a.jpg`, `../../media/a.jpg`), under
 * the base path for `root` links (`/media/a.jpg`, `/site/media/a.jpg`).
 */
function addressFrom(from: string, path: string, options: LinkOptions): string {
  if (options.links === "relative")
    return "../".repeat(from === "" ? 0 : from.split("/").length) + path;
  return `${options.basePath ?? ""}/${path}`;
}

function relocateItem(
  item: MediaItem,
  move: (url: string) => string,
): MediaItem {
  if (item.kind === "image")
    return {
      ...item,
      url: move(item.url),
      ...(item.variants && {
        variants: item.variants.map((v) => ({ ...v, url: move(v.url) })),
      }),
    };
  return {
    ...item,
    source:
      item.source.type === "upload"
        ? { ...item.source, url: move(item.source.url) }
        : item.source,
    ...(item.captions && {
      captions: item.captions.map((c) => ({ ...c, url: move(c.url) })),
    }),
  };
}

/**
 * The spec with every mapped media address written from the page with slug
 * `from`. Only `mediaLibrary` changes, and every media address on a page is
 * read from it (the sections' media index, the head, the logos, `media:`
 * pictures in a post's body), so one place covers them all. A `url` video's
 * address is never moved: the client keeps it online.
 */
export function relocateMedia(
  spec: SiteSpec,
  from: string,
  paths: MediaPaths,
  options: LinkOptions,
): SiteSpec {
  const move = (url: string): string => {
    const path = Object.hasOwn(paths, url) ? paths[url] : undefined;
    return path === undefined ? url : addressFrom(from, path, options);
  };
  return {
    ...spec,
    mediaLibrary: spec.mediaLibrary.map((item) => relocateItem(item, move)),
  };
}
