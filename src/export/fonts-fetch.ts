import { isCuratedFamily } from "@/spec";
import type { FontFetcher } from "./fonts";

/**
 * The free adapter of `FontFetcher` (P9.10): plain HTTP with the platform's
 * `fetch`, three fixed sources and nothing else.
 *
 * - The stylesheet: Google's CSS API (`fonts.googleapis.com/css2`). It picks
 *   the file format from the browser it sees, so the request says it is a
 *   current Chrome; that is what makes the reply woff2.
 * - The files: `fonts.gstatic.com`, over https, as the reply names them.
 * - The licence: the family's `OFL.txt` in the official `google/fonts`
 *   repository, at one pinned commit (`GOOGLE_FONTS_REPO_REF`), so the text
 *   cannot change under an export. Only a curated family is read, so no
 *   spec text reaches the address.
 *
 * Every address is checked before any request, and redirects are refused, so
 * a reply cannot send the server anywhere else. Each request has a time limit.
 */

/** A commit of `github.com/google/fonts` (2026-12-04). Raise it by hand when the licence files should be re-read. */
export const GOOGLE_FONTS_REPO_REF = "4662aa00aa3cbe69de11428b65ead922c2ab9683";

const CSS_PREFIX = "https://fonts.googleapis.com/css2?";
const FILE_PREFIX = "https://fonts.gstatic.com/";
const REQUEST_MS = 15_000;
/** Google's replies are small; anything bigger is not a font reply (X.33). */
export const MAX_CSS_BYTES = 256 * 1024;
export const MAX_FONT_BYTES = 2 * 1024 * 1024;
const BROWSER =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export interface HttpFontFetcherOptions {
  /** Default: the global `fetch`. Tests pass a fake. */
  fetch?: typeof globalThis.fetch;
  /**
   * The end-to-end tests' server on this machine (`exportTestOrigin`): the
   * three kinds of request go there, under `/fonts-test/`, instead of to
   * Google and GitHub, after the same address checks. Never set in production.
   */
  testOrigin?: string;
}

export function httpFontFetcher(
  options: HttpFontFetcherOptions = {},
): FontFetcher {
  const fetchFn = options.fetch ?? globalThis.fetch;
  const test = options.testOrigin?.replace(/\/+$/, "");

  async function get(url: string): Promise<Response> {
    const response = await fetchFn(url, {
      redirect: "error",
      headers: { "user-agent": BROWSER },
      signal: AbortSignal.timeout(REQUEST_MS),
    });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response;
  }
  /** The body, read with a limit: a longer reply is refused before it is held in memory. */
  async function read(response: Response, max: number): Promise<Uint8Array> {
    const declared = Number(response.headers.get("content-length"));
    const tooLarge = () =>
      new Error(`${response.url || "A font reply"} is too large`);
    if (Number.isFinite(declared) && declared > max) throw tooLarge();
    const reader = response.body?.getReader();
    if (!reader) return new Uint8Array();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel();
        throw tooLarge();
      }
      chunks.push(value);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
  const refuse = (url: string): never => {
    throw new Error(`Refused ${url}: not a font address`);
  };

  return {
    async css(url) {
      if (!url.startsWith(CSS_PREFIX)) refuse(url);
      const at = test
        ? `${test}/fonts-test/css2?${url.slice(CSS_PREFIX.length)}`
        : url;
      return new TextDecoder().decode(await read(await get(at), MAX_CSS_BYTES));
    },
    async file(url) {
      if (!url.startsWith(FILE_PREFIX) || url.includes("@")) refuse(url);
      const at = test
        ? `${test}/fonts-test/gstatic/${url.slice(FILE_PREFIX.length)}`
        : url;
      return read(await get(at), MAX_FONT_BYTES);
    },
    async licence(family) {
      if (!isCuratedFamily(family)) refuse(family);
      const dir = family.toLowerCase().replace(/ /g, "");
      const at = test
        ? `${test}/fonts-test/ofl/${dir}/OFL.txt`
        : `https://raw.githubusercontent.com/google/fonts/${GOOGLE_FONTS_REPO_REF}/ofl/${dir}/OFL.txt`;
      return (await get(at)).text();
    },
  };
}
