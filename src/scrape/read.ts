import { ScrapeError } from "./types";

/**
 * A response body read up to `maxBytes`, refused as `too-large` by its
 * declared length or as soon as it passes the limit while reading (P7.1;
 * shared with the picture fetch, P7.4). Network and timeout failures while
 * reading are thrown as they come; the caller names them.
 */
export async function readLimited(
  response: Response,
  url: string,
  maxBytes: number,
  tooLarge: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new ScrapeError("too-large", url, tooLarge);
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new ScrapeError("too-large", url, tooLarge);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

/** True for the errors `fetch` and `AbortSignal.timeout` throw on a timeout. */
export function isTimeout(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === "TimeoutError" || name === "AbortError";
}
