import {
  blogPage,
  bodyMediaIds,
  publishedPosts,
  sectionRefs,
  type MediaItem,
  type SiteSpec,
} from "@/spec";
import type { MediaPaths } from "@/renderer";
import type { ExportFile } from "./static-site";

/**
 * The media of the export (P9.2): which files the site needs, the name of each
 * in the package and where to fetch it, then the bytes through a
 * `MediaFetcher`. Choosing the files and names is pure; only
 * `fetchExportMedia` reads anything, and only through the fetcher it is given.
 */

/**
 * The package's media folder. A page with the slug `media` writes
 * `media/index.html` beside the files, which cannot clash: no media file is
 * named `index.html`.
 */
export const MEDIA_FOLDER = "media";

/** One media file of the package: its path from the site's root, and the library address to fetch it from. */
export interface MediaFile {
  path: string;
  /** The address as the spec stores it: a library path (`/media/a.jpg`) or an http(s) URL. */
  source: string;
  /** The library item it belongs to. */
  mediaId: string;
}

/** A media file with its bytes. */
export interface MediaBytes {
  path: string;
  bytes: Uint8Array;
}

/** Reads a media file's bytes from where the library keeps it. */
export interface MediaFetcher {
  fetch(source: string): Promise<Uint8Array>;
}

/**
 * The size from which the export screen warns that the package is large
 * (P9.8 shows it): 100 MB. Free static hosts take more, but a download that
 * big is slow to make, upload and keep.
 */
export const LARGE_PACKAGE_BYTES = 100 * 1024 * 1024;

const IMAGE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "avif",
  "svg",
  "ico",
  "bmp",
]);

const VIDEO_EXTENSIONS: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
};

/**
 * An image's extension from its address's path (the query and fragment are
 * ignored), lower case; `bin` when the path has none we know. A static host
 * picks the content type from it.
 */
function imageExtension(url: string): string {
  const path = new URL(url, "https://library.invalid/").pathname;
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(path)?.[1]?.toLowerCase();
  return ext !== undefined && IMAGE_EXTENSIONS.has(ext) ? ext : "bin";
}

/**
 * The ids of the library items the exported site shows: the media of visible
 * sections (their media list, their fields and the galleries they show), the
 * favicon, the logo, the dark logo on a site with a dark theme, the social
 * images of the site and its pages, and, when a page shows the blog, each
 * published post's cover and the `media:` pictures in its body; then the
 * posters of those videos. Hidden sections and drafts add nothing.
 */
export function usedMediaIds(spec: SiteSpec): Set<string> {
  const used = new Set<string>();
  const add = (id: string | undefined) => {
    if (id !== undefined) used.add(id);
  };
  const galleries = new Map(spec.galleries.map((g) => [g.id, g]));

  for (const page of spec.pages) {
    add(page.seo?.ogImage);
    for (const section of page.sections) {
      if (!section.visible) continue;
      section.media.forEach(add);
      for (const ref of sectionRefs(section)) {
        if (ref.kind === "media") add(ref.id);
        if (ref.kind === "gallery")
          galleries.get(ref.id)?.items.forEach((item) => add(item.mediaId));
      }
    }
  }
  add(spec.meta.favicon);
  add(spec.meta.logo);
  if (spec.design.tokens.darkColors) add(spec.meta.darkLogo);
  add(spec.meta.seo.ogImage);
  if (blogPage(spec)) {
    for (const post of publishedPosts(spec.blog)) {
      add(post.cover);
      bodyMediaIds(post.body).forEach(add);
    }
  }
  for (const item of spec.mediaLibrary)
    if (item.kind === "video" && used.has(item.id)) add(item.poster);
  return used;
}

/** The files of one library item, before names are made unique: `[suffix, extension, source]`. */
function filesOf(item: MediaItem): [string, string, string][] {
  if (item.kind === "image") {
    const copies = [...(item.variants ?? [])].sort((a, b) => a.width - b.width);
    return [
      ["", imageExtension(item.url), item.url],
      ...copies.map((v): [string, string, string] => [
        `.${v.width}w`,
        imageExtension(v.url),
        v.url,
      ]),
    ];
  }
  const { source } = item;
  // Only a <video> carries tracks; an embed shows the provider's own.
  if (source.type !== "upload" && source.type !== "url") return [];
  const tracks = (item.captions ?? []).map(
    (track, i): [string, string, string] => [
      `.${i + 1}.${track.language}`,
      "vtt",
      track.url,
    ],
  );
  // A `url` video stays where the client hosts it.
  return source.type === "upload"
    ? [["", VIDEO_EXTENSIONS[source.mimeType] ?? "bin", source.url], ...tracks]
    : tracks;
}

/**
 * The media files of the export, in library order (each image before its
 * smaller copies, smallest first; a video before its caption tracks). Named
 * `media/<id><suffix>.<ext>`: `img_team.jpg`, `img_team.480w.jpg`,
 * `vid_reel.mp4`, `vid_reel.1.en.vtt`. An id holds no dot, so the part before
 * the first dot names the item and the rest the file of it: no two names
 * clash. Names that differ only in case (`IMG_TEAM`, `img_team`) would clash on
 * a file system that ignores case, so a later one gets `~2`, `~3` after the
 * id. An address used twice is one file. Deterministic: the same spec gives
 * the same list.
 */
export function exportMedia(spec: SiteSpec): MediaFile[] {
  const used = usedMediaIds(spec);
  const bySource = new Set<string>();
  const taken = new Set<string>();
  const files: MediaFile[] = [];
  for (const item of spec.mediaLibrary) {
    if (!used.has(item.id)) continue;
    const parts = filesOf(item).filter(([, , source]) => !bySource.has(source));
    if (parts.length === 0) continue;
    // One stem for all the item's files, so its copies stay together.
    const nameOf = (stem: string) =>
      parts.map(([suffix, ext]) => `${MEDIA_FOLDER}/${stem}${suffix}.${ext}`);
    let stem = item.id;
    for (
      let n = 2;
      nameOf(stem).some((name) => taken.has(name.toLowerCase()));
      n++
    )
      stem = `${item.id}~${n}`;
    nameOf(stem).forEach((path, i) => {
      const [, , source] = parts[i]!;
      if (bySource.has(source)) return; // the same address twice in one item
      bySource.add(source);
      taken.add(path.toLowerCase());
      files.push({ path, source, mediaId: item.id });
    });
  }
  return files;
}

/** The renderer's `mediaPaths`: each source to its file's path. */
export function mediaPathsOf(media: readonly MediaFile[]): MediaPaths {
  return Object.fromEntries(media.map((m) => [m.source, m.path]));
}

/** How many files are fetched at once. */
const CONCURRENCY = 4;

/**
 * The bytes of each media file, in the list's order, through `fetcher`. A
 * failed fetch fails the whole export (a page would point at a missing file),
 * naming the file and its source.
 */
export async function fetchExportMedia(
  media: readonly MediaFile[],
  fetcher: MediaFetcher,
): Promise<MediaBytes[]> {
  const out: MediaBytes[] = new Array<MediaBytes>(media.length);
  let next = 0;
  const worker = async () => {
    while (next < media.length) {
      const i = next++;
      const file = media[i]!;
      try {
        out[i] = { path: file.path, bytes: await fetcher.fetch(file.source) };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Could not fetch ${file.path} from ${file.source}: ${reason}`,
          { cause: error },
        );
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, media.length) }, worker),
  );
  return out;
}

/** The package's size in bytes: the text files as UTF-8, plus the media. */
export function packageSize(
  files: readonly ExportFile[],
  media: readonly MediaBytes[],
): number {
  const encoder = new TextEncoder();
  return (
    files.reduce((sum, f) => sum + encoder.encode(f.contents).byteLength, 0) +
    media.reduce((sum, m) => sum + m.bytes.byteLength, 0)
  );
}

/** Whether the export screen should warn that the package is large. */
export function isLargePackage(bytes: number): boolean {
  return bytes >= LARGE_PACKAGE_BYTES;
}
