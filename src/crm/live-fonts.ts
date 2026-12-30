import type { NextApiRequest, NextApiResponse } from "next";
import { reportError } from "@/monitoring";
import {
  faceFileNames,
  fontFaceCss,
  isWoff2,
  parseFontFaces,
  type FontFace,
  type FontFetcher,
} from "@/export/fonts";
import {
  httpFontFetcher,
  MAX_CSS_BYTES,
  MAX_FONT_BYTES,
} from "@/export/fonts-fetch";
import { LIVE_FONTS_BASE } from "@/renderer/head";
import { CURATED_FONTS, googleFontsCssUrl } from "@/spec";
import { publicSitesEnabled } from "./public-site";

export { LIVE_FONTS_BASE };

/**
 * The fonts of a served site (X.33). The page links `/site-fonts/<family>.css`
 * on its own address, so a visitor's browser never calls Google. Our server
 * reads Google through the export's `FontFetcher` and its checks, and answers
 * with `@font-face` rules and woff2 files at `/site-fonts/<family>/<name>.woff2`.
 *
 * - Only a curated family is served (the list, never request text, makes the
 *   address). Every reply is checked: the stylesheet against the export's
 *   strict grammar (anything else throws), a file must be on `fonts.gstatic.com`
 *   (the grammar), start with the woff2 signature and stay under the size limit
 *   (`MAX_FONT_BYTES`, in the fetcher). A refused reply is a 502 that no cache keeps.
 * - Nothing is stored here: the CDN keeps each answer for a week (`s-maxage`),
 *   so Google is asked once per family and week, not once per visitor.
 * - On while public sites are on, a plain 404 otherwise (`publicSitesEnabled`).
 * - Fonts are not rate limited by the `/live/` rule (they sit outside `/live/`).
 */

const family = (slug: string): string | null =>
  CURATED_FONTS.find((f) => f.family.toLowerCase().replace(/ /g, "-") === slug)
    ?.family ?? null;

async function facesOf(
  name: string,
  fetcher: FontFetcher,
): Promise<FontFace[]> {
  const slot = { family: name, source: "google" as const };
  const address = googleFontsCssUrl({ heading: slot, body: slot });
  if (address === null) throw new Error("No font address");
  const css = await fetcher.css(address);
  if (css.length > MAX_CSS_BYTES)
    throw new Error("The font stylesheet is too large");
  return parseFontFaces(css);
}

/** The `@font-face` rules of a family, files on our own address; `null` for an unknown family. Throws on a refused reply. */
export async function liveFontCss(
  slug: string,
  fetcher: FontFetcher,
): Promise<string | null> {
  const name = family(slug);
  if (name === null) return null;
  const faces = await facesOf(name, fetcher);
  const names = faceFileNames(name, faces);
  return `/* ${name}: SIL Open Font License 1.1, ${LIVE_FONTS_BASE}/${slug}/OFL.txt */\n${fontFaceCss(
    name,
    faces.map((f) => ({
      ...f,
      url: `${LIVE_FONTS_BASE}/${slug}/${names.get(f.url)!}.woff2`,
    })),
  )}`;
}

/** The OFL text of a curated family (it travels with the font), or `null` for an unknown family. Throws when the reply is not the OFL. */
export async function liveFontLicence(
  slug: string,
  fetcher: FontFetcher,
): Promise<string | null> {
  const name = family(slug);
  if (name === null) return null;
  const text = await fetcher.licence(name);
  if (!/SIL Open Font License/i.test(text) || text.length > 64 * 1024)
    throw new Error("the licence text is not the SIL Open Font License");
  return text;
}

/** The bytes of one face, or `null` when the family or the name is not one the stylesheet lists. Throws on a refused reply. */
export async function liveFontFile(
  slug: string,
  file: string,
  fetcher: FontFetcher,
): Promise<Uint8Array | null> {
  const name = family(slug);
  if (name === null || !/^[a-z0-9-]+$/.test(file)) return null;
  const faces = await facesOf(name, fetcher);
  const url = [...faceFileNames(name, faces)].find(([, n]) => n === file)?.[0];
  if (url === undefined) return null;
  const bytes = await fetcher.file(url);
  if (bytes.length > MAX_FONT_BYTES) throw new Error(`${file} is too large`);
  if (!isWoff2(bytes)) throw new Error(`${file} is not a woff2 file`);
  return bytes;
}

const KEEP =
  "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";

export async function serveLiveFont(
  req: NextApiRequest,
  res: NextApiResponse,
  segments: string[],
  options: {
    fetcher?: FontFetcher;
    env?: Record<string, string | undefined>;
  } = {},
): Promise<void> {
  const plain = (status: number, text: string) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.status(status).send(text);
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return plain(405, "Method not allowed");
  }
  if (!publicSitesEnabled(options.env ?? process.env))
    return plain(404, "Not found");

  const fetcher = options.fetcher ?? httpFontFetcher();
  const head = req.method === "HEAD";
  try {
    let css: string | null = null;
    let file: Uint8Array | null = null;
    let licence: string | null = null;
    const [first, second] = segments;
    if (segments.length === 1 && first?.endsWith(".css")) {
      css = await liveFontCss(first.slice(0, -4), fetcher);
    } else if (segments.length === 2 && second === "OFL.txt") {
      licence = await liveFontLicence(first!, fetcher);
    } else if (segments.length === 2 && second?.endsWith(".woff2")) {
      file = await liveFontFile(first!, second.slice(0, -6), fetcher);
    }
    if (css === null && file === null && licence === null)
      return plain(404, "Not found");
    res.setHeader("Cache-Control", KEEP);
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (licence !== null) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.status(200).send(head ? "" : licence);
    } else if (css !== null) {
      res.setHeader("Content-Type", "text/css; charset=utf-8");
      res.status(200).send(head ? "" : css);
    } else {
      res.setHeader("Content-Type", "font/woff2");
      res.status(200).send(head ? "" : Buffer.from(file!));
    }
  } catch (error) {
    await reportError(error, { where: "live:fonts", path: "/site-fonts" });
    plain(502, "Unavailable");
  }
}
