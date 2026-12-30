import {
  googleFontsCssUrl,
  isCuratedFamily,
  type FontSlot,
  type SiteSpec,
} from "@/spec";
import type { ExportFile } from "./static-site";
import { isUsableWoff2 } from "./woff2";
import type { MediaFetcher } from "./media";

/**
 * The fonts of the export (P9.10): each curated Google family the site uses
 * is fetched once, at export time, and written into the package, so the
 * exported site makes no request to Google. Choosing the families and writing
 * the CSS is pure; only `fetchExportFonts` reads anything, and only through
 * the `FontFetcher` it is given (`httpFontFetcher` in `fonts-fetch.ts` is the
 * free adapter; tests pass a mock).
 *
 * What is written, from the site's root: `fonts/<family>/<family>-<subset>-
 * <weight>-<style>.woff2` (one file per face and Google subset, so a visitor
 * downloads only the subsets their text needs, through `unicode-range`) and
 * `fonts/<family>/OFL.txt` (the licence text, which begins with the
 * copyright notice). `@font-face` rules with relative addresses go first in
 * `site.css`. Uploaded files with metadata are fetched through the configured
 * media origin and packaged with the recorded licence note. Legacy uploads
 * without files and Google families outside the curated list fall back.
 *
 * Whatever comes back from the network is checked before it is written: the
 * rules' values are matched against a strict grammar (so a hostile reply
 * cannot add CSS to the stylesheet), a file must be on `fonts.gstatic.com`
 * and start with the woff2 signature, and the licence must be the OFL. A
 * failure stops the export (`ExportFontsError`): a package is never built
 * that points at Google or lacks a font it names.
 */

/** One file of the package with its bytes: a font or a licence text. */
export interface FontBytes {
  path: string;
  bytes: Uint8Array;
}

/** Reads the three kinds of thing a font needs. Each throws on any failure. */
export interface FontFetcher {
  /** The text of Google's CSS API reply for `url` (built by `googleFontsCssUrl`). */
  css(url: string): Promise<string>;
  /** The bytes of a woff2 file named in that reply. */
  file(url: string): Promise<Uint8Array>;
  /** The OFL text of a curated family. */
  licence(family: string): Promise<string>;
}

export class ExportFontsError extends Error {
  constructor(
    message: string,
    /** The family that failed, when one is known. */
    readonly family: string | null = null,
  ) {
    super(message);
    this.name = "ExportFontsError";
  }
}

/** One face of a family, as Google's CSS describes it. */
export interface FontFace {
  /** Google's subset name (`latin`, `latin-ext`, `cyrillic`...), or `""`. */
  subset: string;
  style: "normal" | "italic";
  /** `400`, or a range such as `100 900`. */
  weight: string;
  unicodeRange: string | undefined;
  /** The file's address. */
  url: string;
}

/** Every font the site's pages use: the site's two, then those single sections choose, without repeats. */
export function usedFonts(spec: SiteSpec): FontSlot[] {
  const all: FontSlot[] = [
    spec.design.tokens.fonts.heading,
    spec.design.tokens.fonts.body,
  ];
  if (spec.design.navbar?.font) all.push(spec.design.navbar.font);
  for (const page of spec.pages)
    for (const s of page.sections) {
      if (!s.visible) continue;
      if (s.style?.headingFont) all.push(s.style.headingFont);
      if (s.style?.bodyFont) all.push(s.style.bodyFont);
      for (const runs of Object.values(s.textStyles ?? {}))
        for (const run of runs) if (run.font) all.push(run.font);
    }
  const seen = new Set<string>();
  return all.filter((f) => {
    const key = `${f.source}:${f.family}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The families the export fetches: curated Google ones the site uses, in order, once. */
export function exportFontFamilies(spec: SiteSpec): string[] {
  const out: string[] = [];
  for (const f of usedFonts(spec))
    if (
      f.source === "google" &&
      isCuratedFamily(f.family) &&
      !out.includes(f.family)
    )
      out.push(f.family);
  return out;
}

const GSTATIC = /^https:\/\/fonts\.gstatic\.com\/[A-Za-z0-9._~\-/%]+$/;
const STYLE = /^(?:normal|italic)$/;
const WEIGHT = /^[1-9]00(?: [1-9]00)?$/;
const RANGE =
  /^U\+[0-9A-Fa-f?]{1,6}(?:-[0-9A-Fa-f]{1,6})?(?:, ?U\+[0-9A-Fa-f?]{1,6}(?:-[0-9A-Fa-f]{1,6})?)*$/;
const SRC =
  /^url\(\s*(['"]?)([^'")\s]+)\1\s*\)\s*format\(\s*['"]woff2['"]\s*\)$/;
const BLOCK = /(?:\/\*\s*([^*]*?)\s*\*\/\s*)?@font-face\s*\{([^}]*)\}/g;
const KNOWN = new Set([
  "font-family",
  "font-style",
  "font-weight",
  "font-display",
  "src",
  "unicode-range",
]);

/** The faces of Google's CSS reply. Throws `ExportFontsError` for anything outside the grammar above. */
export function parseFontFaces(css: string): FontFace[] {
  const faces: FontFace[] = [];
  for (const match of css.matchAll(BLOCK)) {
    const decl = new Map<string, string>();
    for (const part of (match[2] ?? "").split(";")) {
      if (part.trim() === "") continue;
      const colon = part.indexOf(":");
      const name = part.slice(0, colon).trim().toLowerCase();
      if (colon < 0 || !KNOWN.has(name))
        throw new ExportFontsError(
          `The font stylesheet holds something unexpected: ${JSON.stringify(part.trim().slice(0, 60))}`,
        );
      decl.set(name, part.slice(colon + 1).trim());
    }
    const style = decl.get("font-style");
    const weight = decl.get("font-weight");
    const range = decl.get("unicode-range");
    const src = SRC.exec(decl.get("src") ?? "");
    if (!style || !STYLE.test(style))
      throw new ExportFontsError("A font face has no usable font-style");
    if (!weight || !WEIGHT.test(weight))
      throw new ExportFontsError("A font face has no usable font-weight");
    if (range !== undefined && !RANGE.test(range))
      throw new ExportFontsError("A font face has an unusable unicode-range");
    const url = src?.[2];
    if (!url || !GSTATIC.test(url))
      throw new ExportFontsError(
        "A font face is not a woff2 file on fonts.gstatic.com",
      );
    faces.push({
      subset: (match[1] ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "")
        .slice(0, 30),
      style: style as FontFace["style"],
      weight,
      unicodeRange: range,
      url,
    });
  }
  if (faces.length === 0)
    throw new ExportFontsError("The font stylesheet holds no font");
  return faces;
}

/** One `@font-face` rule per face; every `url` is already the package's relative path. */
export function fontFaceCss(
  family: string,
  faces: readonly FontFace[],
): string {
  return faces
    .map(
      (f) =>
        `@font-face{font-family:"${family}";font-style:${f.style};font-weight:${f.weight};font-display:swap;src:url("${f.url}") format("woff2")${f.unicodeRange ? `;unicode-range:${f.unicodeRange}` : ""}}`,
    )
    .join("\n");
}

/** `site.css` with the font rules in front; every other file as it was. */
export function withFontFaces(files: ExportFile[], css: string): ExportFile[] {
  if (css === "") return files;
  return files.map((f) =>
    f.path === "site.css" ? { ...f, contents: `${css}\n${f.contents}` } : f,
  );
}

export interface ExportFonts {
  /** The `@font-face` rules, for the front of `site.css`; `""` with no family. */
  css: string;
  /** Font files and licence texts, paths from the site's root. */
  files: FontBytes[];
  /** The families written, in order. */
  families: string[];
}

/** Whether the bytes start with the woff2 signature (`wOF2`). */
export const isWoff2 = (b: Uint8Array): boolean =>
  b.length > 4 &&
  b[0] === 0x77 &&
  b[1] === 0x4f &&
  b[2] === 0x46 &&
  b[3] === 0x32;

export const slugOf = (family: string): string =>
  family.toLowerCase().replace(/ /g, "-");

/** The folder of a family's files in the site, with its closing slash: `fonts/inter/`. */
export const exportFontFolder = (family: string): string =>
  `fonts/${slugOf(family)}/`;

/**
 * The file name of each face, by the face's address: `<family>-<subset>-<weight>-<style>`,
 * made unique. Shared with the served site's fonts (X.33), so both name a file alike.
 */
export function faceFileNames(
  family: string,
  faces: readonly FontFace[],
): Map<string, string> {
  const slug = slugOf(family);
  const names = new Map<string, string>();
  const taken = new Set<string>();
  for (const f of faces) {
    if (names.has(f.url)) continue;
    const stem = `${slug}-${f.subset || "part"}-${f.weight.replace(" ", "-")}-${f.style}`;
    let name = stem;
    for (let n = 2; taken.has(name); n++) name = `${stem}-${n}`;
    taken.add(name);
    names.set(f.url, name);
  }
  return names;
}

async function fetchFamily(
  family: string,
  fetcher: FontFetcher,
): Promise<{ css: string; files: FontBytes[] }> {
  const slot: FontSlot = { family, source: "google" };
  const address = googleFontsCssUrl({ heading: slot, body: slot });
  if (address === null) throw new ExportFontsError("No font address", family);
  const faces = parseFontFaces(await fetcher.css(address));

  const slug = slugOf(family);
  const pathOfUrl = faceFileNames(family, faces);
  const urls = [...pathOfUrl.keys()];
  const bytes = await Promise.all(urls.map((u) => fetcher.file(u)));
  const files: FontBytes[] = urls.map((u, i) => {
    if (!isWoff2(bytes[i]!))
      throw new ExportFontsError(`${u} is not a woff2 file`);
    return {
      path: `fonts/${slug}/${pathOfUrl.get(u)!}.woff2`,
      bytes: bytes[i]!,
    };
  });

  const licence = await fetcher.licence(family);
  if (!/SIL Open Font License/i.test(licence))
    throw new ExportFontsError(
      "the licence text is not the SIL Open Font License",
    );
  files.push({
    path: `fonts/${slug}/OFL.txt`,
    bytes: new TextEncoder().encode(licence),
  });

  return {
    css: fontFaceCss(
      family,
      faces.map((f) => ({
        ...f,
        url: `fonts/${slug}/${pathOfUrl.get(f.url)!}.woff2`,
      })),
    ),
    files,
  };
}

/**
 * Fetch the files, licences and rules of every family `exportFontFamilies`
 * names. Families are read one after the other (the files of one family in
 * parallel), so a failure names the first family that failed. Throws
 * `ExportFontsError`; nothing is returned half done.
 */
export async function fetchExportFonts(
  spec: SiteSpec,
  fetcher: FontFetcher,
  uploadedFetcher?: MediaFetcher,
): Promise<ExportFonts> {
  const families = exportFontFamilies(spec);
  const css: string[] = [];
  const files: FontBytes[] = [];
  for (const family of families) {
    try {
      const done = await fetchFamily(family, fetcher);
      css.push(done.css);
      files.push(...done.files);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new ExportFontsError(
        `The font "${family}" could not be fetched for the export: ${reason}`,
        family,
      );
    }
  }
  for (const font of usedFonts(spec)) {
    if (font.source !== "upload" || !font.file) continue;
    try {
      if (!uploadedFetcher) throw new Error("No uploaded font fetcher");
      const bytes = await uploadedFetcher.fetch(
        `/storage/v1/object/public/media/${font.file.path}`,
      );
      if (!isUsableWoff2(bytes)) throw new Error("Invalid WOFF2 file");
      // The file's own folder, with or without a company before it.
      const id = font.file.path.split("/").at(-2);
      const folder = `fonts/uploads/${slugOf(font.family)}-${id}/`;
      const path = `${folder}font.woff2`;
      files.push({ path, bytes });
      files.push({
        path: `${folder}licence.txt`,
        bytes: new TextEncoder().encode(font.file.licenceNote),
      });
      css.push(
        fontFaceCss(font.family, [
          {
            subset: "",
            style: "normal",
            weight: "400",
            unicodeRange: undefined,
            url: path,
          },
        ]),
      );
      families.push(font.family);
    } catch (error) {
      throw new ExportFontsError(
        `The font "${font.family}" could not be fetched for the export: ${error instanceof Error ? error.message : String(error)}`,
        font.family,
      );
    }
  }
  return { css: css.join("\n"), files, families };
}
