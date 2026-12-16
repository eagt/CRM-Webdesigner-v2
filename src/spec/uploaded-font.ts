/** Maximum accepted custom WOFF2 file size (4 MiB). */
export const MAX_UPLOADED_FONT_BYTES = 4 * 1024 * 1024;

/**
 * Check the WOFF2 container header before accepting or exporting bytes.
 * This is a structural check, not a substitute for a font decoder.
 */
export function isValidUploadedFont(bytes: Uint8Array): boolean {
  if (bytes.length < 48 || bytes.length > MAX_UPLOADED_FONT_BYTES) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x774f4632) return false;
  if (view.getUint32(8) !== bytes.length) return false;
  const tables = view.getUint16(12);
  if (tables === 0 || tables > 63 || view.getUint16(14) !== 0) return false;
  if (view.getUint32(16) === 0 || view.getUint32(20) === 0) return false;
  if (view.getUint32(20) > bytes.length - 48) return false;
  for (const offset of [28, 40]) {
    const start = view.getUint32(offset);
    const length = view.getUint32(offset + 4);
    if ((start === 0) !== (length === 0)) return false;
    if (start !== 0 && (start < 48 || start + length > bytes.length))
      return false;
  }
  return true;
}
