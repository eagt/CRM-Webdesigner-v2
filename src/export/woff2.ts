import { brotliDecompressSync } from "node:zlib";
import { isValidUploadedFont } from "@/spec/uploaded-font";

// WOFF2 table directory and compressed stream checks:
// https://www.w3.org/TR/2024/REC-WOFF2-20240808/#table_dir_format
// This does not reconstruct glyph outlines; the browser remains the final decoder.
const MAX_DECOMPRESSED_BYTES = 32 * 1024 * 1024;

export function isUsableWoff2(bytes: Uint8Array): boolean {
  if (!isValidUploadedFont(bytes)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Collections have a second directory and are not accepted by this uploader.
  if (view.getUint32(4) === 0x74746366) return false;
  let pos = 48;
  let expected = 0;
  const readBase128 = (): number => {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      if (pos >= bytes.length) throw new Error("Truncated length");
      const byte = bytes[pos++];
      if (i === 0 && byte === 0x80) throw new Error("Noncanonical length");
      if (value > 0x1ffffff) throw new Error("Length overflow");
      value = value * 128 + (byte & 127);
      if (!(byte & 128)) return value;
    }
    throw new Error("Length too long");
  };
  try {
    for (let i = 0; i < view.getUint16(12); i++) {
      if (pos >= bytes.length) return false;
      const flags = bytes[pos++];
      const index = flags & 63;
      const version = flags >> 6;
      let tag =
        index === 10
          ? "glyf"
          : index === 11
            ? "loca"
            : index === 3
              ? "hmtx"
              : "other";
      if (index === 63) {
        if (pos + 4 > bytes.length) return false;
        tag = String.fromCharCode(...bytes.subarray(pos, pos + 4));
        pos += 4;
      }
      const original = readBase128();
      const glyfOrLoca = tag === "glyf" || tag === "loca";
      if (
        glyfOrLoca
          ? version !== 0 && version !== 3
          : tag === "hmtx"
            ? version > 1
            : version !== 0
      )
        return false;
      const transformed = glyfOrLoca ? version === 0 : version !== 0;
      const length = transformed ? readBase128() : original;
      if (tag === "loca" && transformed && length !== 0) return false;
      expected += length;
      if (expected > MAX_DECOMPRESSED_BYTES) return false;
    }
    const compressedLength = view.getUint32(20);
    if (pos + compressedLength > bytes.length || expected === 0) return false;
    const decompressed = brotliDecompressSync(
      bytes.subarray(pos, pos + compressedLength),
      { maxOutputLength: MAX_DECOMPRESSED_BYTES },
    );
    return decompressed.length === expected;
  } catch {
    return false;
  }
}
