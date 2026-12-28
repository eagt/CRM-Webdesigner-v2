import { describe, expect, it } from "vitest";
import { sniffMediaType, contentMatches } from "@/crm/media/sniff";

// X.3i: the real content of an uploaded file, read from its first bytes. The
// type a browser declares comes from the file's extension, so it proves nothing.

const bytes = (...values: number[]) => Uint8Array.from(values);
const ascii = (text: string) => new TextEncoder().encode(text);
const at = (offset: number, text: string) =>
  Uint8Array.from([...new Array(offset).fill(0), ...ascii(text)]);

const PNG = bytes(137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 16);
const GIF = ascii("GIF89a\u0001\u0000");
const WEBP = Uint8Array.from([
  ...ascii("RIFF"),
  1,
  2,
  3,
  4,
  ...ascii("WEBPVP8 "),
]);
const AVIF = Uint8Array.from([0, 0, 0, 28, ...ascii("ftypavif"), 0, 0]);
const MP4 = Uint8Array.from([0, 0, 0, 32, ...ascii("ftypisom"), 0, 0]);
const WEBM = bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42);
const VTT = ascii("WEBVTT\n\n00:00.000 --> 00:01.000\nHi");

describe("sniffMediaType", () => {
  it.each([
    ["image/png", PNG],
    ["image/jpeg", JPEG],
    ["image/gif", GIF],
    ["image/webp", WEBP],
    ["image/avif", AVIF],
    ["video/mp4", MP4],
    ["video/webm", WEBM],
    ["text/vtt", VTT],
  ])("recognises %s", (type, data) => {
    expect(sniffMediaType(data)).toBe(type);
  });

  it("accepts a caption file that starts with a byte order mark", () => {
    expect(sniffMediaType(Uint8Array.from([0xef, 0xbb, 0xbf, ...VTT]))).toBe(
      "text/vtt",
    );
  });

  it.each([
    ["HTML", ascii("<html><script>alert(1)</script></html>")],
    ["SVG", ascii("<svg xmlns='http://www.w3.org/2000/svg'/>")],
    ["a script", ascii("#!/bin/sh\nrm -rf /")],
    ["a WOFF2 font", ascii("wOF2\u0000\u0001\u0000\u0000")],
    [
      "a RIFF file that is not WebP",
      Uint8Array.from([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVEfmt ")]),
    ],
    [
      "a HEIC picture",
      Uint8Array.from([0, 0, 0, 24, ...ascii("ftypheic"), 0, 0]),
    ],
    ["a caption word that is not a header", ascii("WEBVTTX\n")],
    ["an empty file", new Uint8Array(0)],
    ["three bytes", bytes(137, 80, 78)],
    ["a PNG signature cut short", bytes(137, 80, 78, 71, 13, 10, 26)],
    ["a type name too late (ftyp at 8)", at(8, "ftypisom")],
  ])("refuses %s", (_label, data) => {
    expect(sniffMediaType(data)).toBeNull();
  });
});

describe("contentMatches", () => {
  it("is true only when the content is what the file says it is", () => {
    expect(contentMatches("image/png", PNG)).toBe(true);
    expect(contentMatches("image/jpeg", PNG)).toBe(false);
    expect(contentMatches("image/png", ascii("<html>"))).toBe(false);
    expect(contentMatches("video/mp4", WEBM)).toBe(false);
    expect(contentMatches("text/vtt", VTT)).toBe(true);
    expect(contentMatches("font/woff2", ascii("wOF2"))).toBe(false);
  });
});
