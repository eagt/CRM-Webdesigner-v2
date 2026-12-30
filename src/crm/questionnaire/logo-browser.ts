import { putToSignedUrl } from "@/crm/media/send";
import { readImageSize } from "@/editor/media-browser";
import type { PrepareOutcome, PrepareRequest } from "@/crm/media/uploads";
import type { VerifyOutcome } from "@/crm/media/verify";
import type { LogoHost } from "./logo";

/**
 * The browser half of a logo upload (P3.14): reading the picture's size,
 * making the square copy for the browser tab, and sending a file. It needs
 * canvas and `createImageBitmap`, so it only runs in a browser; the form's
 * tests use a fake host and the e2e test runs this for real.
 */

export type PrepareUpload = (
  request: PrepareRequest,
) => Promise<PrepareOutcome | { ok: false; reason: "signed-out" | "limit" }>;

/** The server step that reads the stored files back (X.32). */
export type VerifyUpload = (request: {
  paths: string[];
}) => Promise<VerifyOutcome | { ok: false; reason: "signed-out" }>;

/**
 * A square PNG, `size` pixels a side, with the picture inside it (the whole
 * picture, centred, on a transparent background), or `null` when the browser
 * cannot make one. Browsers draw a tab icon square, so a wide logo made square
 * here is not squashed.
 */
export async function makeSquareIcon(
  file: File,
  size: number,
): Promise<File | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const scale = Math.min(size / bitmap.width, size / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    context.drawImage(
      bitmap,
      Math.round((size - width) / 2),
      Math.round((size - height) / 2),
      width,
      height,
    );
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob || blob.type !== "image/png") return null;
    return new File([blob], "icon.png", { type: "image/png" });
  } finally {
    bitmap.close();
  }
}

/**
 * The host for the form, or `null` when the page gave no way to prepare an
 * upload (the form then says uploading is not available).
 */
export function logoHostFor(
  prepare: PrepareUpload | undefined,
  verify?: VerifyUpload,
): LogoHost | null {
  if (!prepare) return null;
  return {
    ...(verify ? { verify: (paths: string[]) => verify({ paths }) } : {}),
    prepare,
    send: (signedUrl, file) => putToSignedUrl(signedUrl, file),
    readImage: readImageSize,
    makeIcon: makeSquareIcon,
  };
}
