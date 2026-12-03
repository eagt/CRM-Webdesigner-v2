/**
 * The type and size of a picture, read from its first bytes (P7.4). No
 * decoding and no dependency: each format states its dimensions in a fixed
 * header. Only the raster types the media library accepts are recognised;
 * SVG (which can carry script) and anything else is `null`.
 */

export const PICTURE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
] as const;

export type PictureType = (typeof PICTURE_TYPES)[number];

export interface ImageSize {
  type: PictureType;
  width: number;
  height: number;
}

const ascii = (b: Uint8Array, at: number, text: string) =>
  [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
const u16be = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const u16le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const u24le = (b: Uint8Array, at: number) =>
  b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);
const u32be = (b: Uint8Array, at: number) =>
  ((b[at]! << 24) >>> 0) + (b[at + 1]! << 16) + (b[at + 2]! << 8) + b[at + 3]!;
const u32le = (b: Uint8Array, at: number) =>
  (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0;

function png(b: Uint8Array): [number, number] | null {
  if (b.length < 24 || !ascii(b, 1, "PNG") || !ascii(b, 12, "IHDR")) {
    return null;
  }
  return [u32be(b, 16), u32be(b, 20)];
}

function gif(b: Uint8Array): [number, number] | null {
  if (b.length < 10 || !(ascii(b, 0, "GIF87a") || ascii(b, 0, "GIF89a"))) {
    return null;
  }
  return [u16le(b, 6), u16le(b, 8)];
}

/** Start-of-frame markers (baseline, extended, progressive, lossless...). */
const SOF = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function jpeg(b: Uint8Array): [number, number] | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let at = 2;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at += 1; // fill byte
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    const length = u16be(b, at + 2);
    if (length < 2) return null;
    if (SOF.has(marker)) {
      if (at + 9 > b.length) return null;
      return [u16be(b, at + 7), u16be(b, at + 5)];
    }
    at += 2 + length;
  }
  return null;
}

function webp(b: Uint8Array): [number, number] | null {
  if (b.length < 30 || !ascii(b, 0, "RIFF") || !ascii(b, 8, "WEBP")) {
    return null;
  }
  if (ascii(b, 12, "VP8X")) return [u24le(b, 24) + 1, u24le(b, 27) + 1];
  if (ascii(b, 12, "VP8 ")) {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return [u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff];
  }
  if (ascii(b, 12, "VP8L")) {
    if (b[20] !== 0x2f) return null;
    const bits = u32le(b, 21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  return null;
}

/** AVIF: an ISO-BMFF file with an `avif`/`avis` brand; the size is in `ispe`. */
function avif(b: Uint8Array): [number, number] | null {
  if (b.length < 16 || !ascii(b, 4, "ftyp")) return null;
  const ftypEnd = Math.min(u32be(b, 0), b.length);
  let branded = false;
  for (let at = 8; at + 4 <= ftypEnd; at += 4) {
    if (ascii(b, at, "avif") || ascii(b, at, "avis")) branded = true;
  }
  if (!branded) return null;
  // The `ispe` box sits a few levels down (meta > iprp > ipco); a scan for its
  // name is enough, and the first one belongs to the primary image in practice.
  for (let at = ftypEnd; at + 16 <= b.length; at += 1) {
    if (ascii(b, at, "ispe") && at >= 4 && u32be(b, at - 4) >= 20) {
      return [u32be(b, at + 8), u32be(b, at + 12)];
    }
  }
  return null;
}

const READERS: [PictureType, (b: Uint8Array) => [number, number] | null][] = [
  ["image/png", png],
  ["image/jpeg", jpeg],
  ["image/gif", gif],
  ["image/webp", webp],
  ["image/avif", avif],
];

/** The type and size of a picture, or `null` when it is not one we accept. */
export function imageSize(bytes: Uint8Array): ImageSize | null {
  for (const [type, read] of READERS) {
    const size = read(bytes);
    if (size) {
      const [width, height] = size;
      return width > 0 && height > 0 ? { type, width, height } : null;
    }
  }
  return null;
}
