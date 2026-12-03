/**
 * Synthetic image files for the picture tests (P7.4). Built by hand, byte by
 * byte: only the headers a size reader needs, then padding. They are not
 * real pictures and were not taken from any site.
 */

const u32be = (n: number) => [
  (n >>> 24) & 255,
  (n >>> 16) & 255,
  (n >>> 8) & 255,
  n & 255,
];
const u16be = (n: number) => [(n >>> 8) & 255, n & 255];
const u16le = (n: number) => [n & 255, (n >>> 8) & 255];
const u24le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const pad = (n: number) => new Array<number>(n).fill(0);

export function png(
  width: number,
  height: number,
  extra = 16,
): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    ...u32be(13),
    ...ascii("IHDR"),
    ...u32be(width),
    ...u32be(height),
    8,
    6,
    0,
    0,
    0,
    ...pad(4 + extra),
  ]);
}

export function gif(width: number, height: number): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([
    ...ascii("GIF89a"),
    ...u16le(width),
    ...u16le(height),
    ...pad(16),
  ]);
}

/** A JPEG with an APP0 segment before the frame header (as most have). */
export function jpeg(width: number, height: number): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    ...u16be(16),
    ...ascii("JFIF"),
    0,
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
    0xff,
    0xc2, // progressive frame header
    ...u16be(17),
    8,
    ...u16be(height),
    ...u16be(width),
    3,
    ...pad(9),
    0xff,
    0xd9,
  ]);
}

function riff(chunk: string, body: number[]): Uint8Array<ArrayBuffer> {
  const data = [
    ...ascii("WEBP"),
    ...ascii(chunk),
    ...u32le(body.length),
    ...body,
  ];
  return Uint8Array.from([...ascii("RIFF"), ...u32le(data.length), ...data]);
}
const u32le = (n: number) => [
  n & 255,
  (n >>> 8) & 255,
  (n >>> 16) & 255,
  (n >>> 24) & 255,
];

export function webpVp8x(
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  return riff("VP8X", [0, 0, 0, 0, ...u24le(width - 1), ...u24le(height - 1)]);
}

export function webpLossy(
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  return riff("VP8 ", [
    0,
    0,
    0, // frame tag
    0x9d,
    0x01,
    0x2a,
    ...u16le(width & 0x3fff),
    ...u16le(height & 0x3fff),
    ...pad(8),
  ]);
}

export function webpLossless(
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const bits = (width - 1) | ((height - 1) << 14);
  return riff("VP8L", [0x2f, ...u32le(bits), ...pad(8)]);
}

/** An AVIF: `ftyp` with the `avif` brand, and an `ispe` box inside `meta`. */
export function avif(width: number, height: number): Uint8Array<ArrayBuffer> {
  const ftyp = [
    ...u32be(20),
    ...ascii("ftyp"),
    ...ascii("avif"),
    ...u32be(0),
    ...ascii("mif1"),
  ];
  const ispe = [
    ...u32be(20),
    ...ascii("ispe"),
    ...u32be(0),
    ...u32be(width),
    ...u32be(height),
  ];
  const meta = [
    ...u32be(12 + ispe.length),
    ...ascii("meta"),
    ...u32be(0),
    ...ispe,
  ];
  return Uint8Array.from([...ftyp, ...meta, ...pad(8)]);
}

export const svg = (): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(
    ascii(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
    ),
  );
