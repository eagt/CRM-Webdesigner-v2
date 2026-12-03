import { httpUrl, SCRAPER_USER_AGENT } from "./fetch-scraper";
import { guardedFetch, type NetworkOptions } from "./guard";
import { imageSize, PICTURE_TYPES, type PictureType } from "./image-size";
import { isTimeout, readLimited } from "./read";
import { ScrapeError } from "./types";

/**
 * One picture of the source site (P7.4). Fetching it is fetching a
 * third-party address, so the page scraper's rules hold: http(s) only, the
 * same plain user agent, a time and a size cap, and only images: the server
 * must call it one of the accepted types AND the bytes must be one (the type
 * stored is the one the bytes show). SVG is refused, as in the media library
 * (it can carry script). `fetch` is passed in, so tests use a fake.
 *
 * The request and every redirect hop go through `guardedFetch` (P7.8): no
 * private, internal or reserved address. Storing it is `src/crm`.
 */

export const DEFAULT_PICTURE_TIMEOUT_MS = 10_000;
export const DEFAULT_PICTURE_MAX_BYTES = 5_000_000;

export interface PictureOptions extends NetworkOptions {
  userAgent?: string;
  timeoutMs?: number;
  maxBytes?: number;
}

export interface FetchedPicture {
  /** The address it was read from, after redirects. */
  url: string;
  bytes: Uint8Array<ArrayBuffer>;
  /** From the bytes, not from the server's header. */
  type: PictureType;
  width: number;
  height: number;
}

const ACCEPTED: ReadonlySet<string> = new Set(PICTURE_TYPES);

/** Throws a `ScrapeError` (`invalid-url`, `unsafe-address`, `too-many-redirects`, `http`, `not-image`, `too-large`, `timeout`, `network`). */
export async function fetchPicture(
  raw: string,
  options: PictureOptions = {},
): Promise<FetchedPicture> {
  const url = httpUrl(raw).href;
  const fetchImpl = guardedFetch({
    fetch: options.fetch,
    resolve: options.resolve,
  });
  const maxBytes = options.maxBytes ?? DEFAULT_PICTURE_MAX_BYTES;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: {
        "user-agent": options.userAgent ?? SCRAPER_USER_AGENT,
        accept: PICTURE_TYPES.join(","),
      },
      signal: AbortSignal.timeout(
        options.timeoutMs ?? DEFAULT_PICTURE_TIMEOUT_MS,
      ),
    });
  } catch (error) {
    if (error instanceof ScrapeError) throw error;
    throw isTimeout(error)
      ? new ScrapeError("timeout", url, "The picture did not arrive in time.")
      : new ScrapeError("network", url, "The picture could not be reached.");
  }
  const finalUrl = response.url || url;
  if (!response.ok) {
    await response.body?.cancel();
    throw new ScrapeError(
      "http",
      finalUrl,
      `The site answered with an error (${response.status}).`,
      response.status,
    );
  }
  const declared = (response.headers.get("content-type") ?? "")
    .split(";")[0]!
    .trim()
    .toLowerCase();
  if (!ACCEPTED.has(declared)) {
    await response.body?.cancel();
    throw new ScrapeError("not-image", finalUrl, "This is not a picture.");
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = await readLimited(
      response,
      finalUrl,
      maxBytes,
      "The picture is too large.",
    );
  } catch (error) {
    if (error instanceof ScrapeError) throw error;
    throw new ScrapeError(
      isTimeout(error) ? "timeout" : "network",
      finalUrl,
      "The picture could not be read in full.",
    );
  }
  const size = imageSize(bytes);
  if (!size) {
    throw new ScrapeError("not-image", finalUrl, "This is not a picture.");
  }
  return { url: finalUrl, bytes, ...size };
}
