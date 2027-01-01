import { putToSignedUrl } from "@/crm/media/send";
import { readImageSize } from "@/editor/media-browser";
import type { PrepareUpload, VerifyUpload } from "./logo-browser";
import type { PhotoHost } from "./photo";

/**
 * The browser half of a photo upload (P3.25b): the host for the form, or `null`
 * when the page gave no way to prepare an upload (the form then says uploading
 * is not available). It needs `fetch` and `createImageBitmap`, so it only runs
 * in a browser.
 */
export function photoHostFor(
  prepare: PrepareUpload | undefined,
  verify?: VerifyUpload,
): PhotoHost | null {
  if (!prepare) return null;
  return {
    ...(verify ? { verify: (paths: string[]) => verify({ paths }) } : {}),
    prepare,
    send: (signedUrl, file) => putToSignedUrl(signedUrl, file),
    readImage: readImageSize,
  };
}
