import { zipSync, type Zippable } from "fflate";
import type { ExportPackage } from "./package";
import { README_PATH, SITE_FOLDER } from "./readme";

/**
 * The zip of an export package (P9.8). Layout, as the README says: `README.md`
 * first, then the site folder (`site/`: pages, stylesheet, host redirect files,
 * `media/` and `fonts/`), then `data/` (spec, media map, blog, redirect CSV). `data/` is
 * never inside `site/`, so uploading the site folder never publishes the spec.
 *
 * Written with fflate (MIT, no dependencies, runs in Node and the browser).
 * The bytes are the same for the same package: entries keep a fixed order, and
 * every entry carries the same fixed modification time (1 January 1980, the
 * earliest a zip can hold), so a second export of an unchanged site is a
 * byte-for-byte copy. Pure: nothing is read or written here.
 */
export interface ZipEntry {
  /** Path inside the zip, with `/`, never absolute and never climbing. */
  path: string;
  bytes: Uint8Array;
}

const encoder = new TextEncoder();

function safePath(path: string): string {
  const parts = path.split("/");
  if (
    path === "" ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes("\0") ||
    parts.some((p) => p === "" || p === "." || p === "..")
  ) {
    throw new Error(`The export has an unsafe path: ${JSON.stringify(path)}`);
  }
  return path;
}

/** Every file of the package with its place in the zip, in zip order. */
export function exportEntries(pkg: ExportPackage): ZipEntry[] {
  const entries: ZipEntry[] = [
    { path: README_PATH, bytes: encoder.encode(pkg.readme.contents) },
    ...pkg.files.map((f) => ({
      path: `${SITE_FOLDER}/${safePath(f.path)}`,
      bytes: encoder.encode(f.contents),
    })),
    ...pkg.media.map((m) => ({
      path: `${SITE_FOLDER}/${safePath(m.path)}`,
      bytes: m.bytes,
    })),
    ...pkg.fonts.map((f) => ({
      path: `${SITE_FOLDER}/${safePath(f.path)}`,
      bytes: f.bytes,
    })),
    ...pkg.data.map((f) => ({
      path: safePath(f.path),
      bytes: encoder.encode(f.contents),
    })),
  ];
  const seen = new Set<string>();
  for (const e of entries) {
    // Names that differ only in case clash when unzipped on macOS or Windows.
    const key = e.path.toLowerCase();
    if (seen.has(key)) {
      throw new Error(`The export holds ${JSON.stringify(e.path)} twice`);
    }
    seen.add(key);
  }
  return entries;
}

/** 1 January 1980, built from local parts so every time zone writes the same DOS time. */
const FIXED_TIME = new Date(1980, 0, 1, 0, 0, 0);

/** Media are already compressed; text is not. */
const STORED = /\.(jpe?g|png|webp|avif|gif|mp4|webm|mov|woff2?)$/i;

export function exportZip(pkg: ExportPackage): Uint8Array {
  const zippable: Zippable = {};
  for (const e of exportEntries(pkg)) {
    zippable[e.path] = [
      e.bytes,
      { level: STORED.test(e.path) ? 0 : 6, mtime: FIXED_TIME },
    ];
  }
  return zipSync(zippable);
}

/** A file name for the download, from the site's name. */
export function zipFileName(siteName: string): string {
  const base = siteName
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${base || "site-export"}.zip`;
}
