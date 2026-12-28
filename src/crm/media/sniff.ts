/**
 * What a media file really is, read from its first bytes (X.3i). The type a
 * browser declares comes from the file's extension, so a page renamed to
 * `photo.png` is declared an image. Only the types the library accepts are
 * known here; anything else, SVG and HTML included, is `null`.
 */

const text = (bytes: Uint8Array, at: number, value: string): boolean =>
  bytes.length >= at + value.length &&
  [...value].every((char, i) => bytes[at + i] === char.charCodeAt(0));

const starts = (bytes: Uint8Array, values: readonly number[]): boolean =>
  bytes.length >= values.length && values.every((v, i) => bytes[i] === v);

/** The brand of an ISO base media file (`ftyp` at byte 4), or `null`. */
function brand(bytes: Uint8Array): string | null {
  if (!text(bytes, 4, "ftyp") || bytes.length < 12) return null;
  return String.fromCharCode(...bytes.subarray(8, 12));
}

/** A WebVTT file starts with "WEBVTT" (after an optional byte order mark), then a space, tab or line end. */
function isVtt(bytes: Uint8Array): boolean {
  const at = starts(bytes, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  if (!text(bytes, at, "WEBVTT")) return false;
  const next = bytes[at + 6];
  return next === undefined || [0x20, 0x09, 0x0a, 0x0d].includes(next);
}

/** Brands that mean a still picture or an audio-only file, not an MP4 video. */
const NOT_MP4 = new Set([
  "avif",
  "avis",
  "heic",
  "heix",
  "mif1",
  "msf1",
  "M4A ",
  "M4B ",
]);

export function sniffMediaType(bytes: Uint8Array): string | null {
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }
  if (starts(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (text(bytes, 0, "GIF87a") || text(bytes, 0, "GIF89a")) return "image/gif";
  if (text(bytes, 0, "RIFF") && text(bytes, 8, "WEBP")) return "image/webp";
  const major = brand(bytes);
  if (major === "avif" || major === "avis") return "image/avif";
  if (major !== null && !NOT_MP4.has(major)) return "video/mp4";
  if (starts(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm";
  if (isVtt(bytes)) return "text/vtt";
  return null;
}

/** Is the content what `declaredType` says? */
export function contentMatches(
  declaredType: string,
  bytes: Uint8Array,
): boolean {
  return sniffMediaType(bytes) === declaredType;
}
