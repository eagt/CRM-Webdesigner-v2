import { putToSignedUrl } from "@/crm/media/send";
import type { PrepareRequest, PrepareOutcome } from "@/crm/media/uploads";
import type { MediaHost } from "./media-types";

/**
 * The browser half of an upload (P4.4): reading an image's size, making the
 * smaller copies, and sending a file. Needs canvas and `createImageBitmap`,
 * so it only runs in a browser; tests give the picker a fake host instead and
 * the e2e test runs this for real.
 */

export async function readImageSize(
  file: File,
): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

/** A WebP copy `width` pixels wide (same shape), or `null` when the browser cannot make one. */
export async function resizeImage(
  file: File,
  width: number,
): Promise<File | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  try {
    if (width >= bitmap.width) return null;
    const height = Math.max(
      1,
      Math.round((bitmap.height * width) / bitmap.width),
    );
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.82),
    );
    if (!blob || blob.type !== "image/webp") return null;
    return new File([blob], file.name, { type: "image/webp" });
  } finally {
    bitmap.close();
  }
}

export interface BrowserHostOptions {
  maxUploadBytes: number;
  usedBytes: number | null;
  prepare: (
    request: PrepareRequest,
  ) => Promise<PrepareOutcome | { ok: false; reason: "signed-out" }>;
  verify?: MediaHost["verify"];
}

/** The real host: the server's `prepare`, then a PUT from the browser. */
export function browserMediaHost(options: BrowserHostOptions): MediaHost {
  return {
    ...options,
    send: (signedUrl, file) => putToSignedUrl(signedUrl, file),
    readImage: readImageSize,
    resize: resizeImage,
  };
}
