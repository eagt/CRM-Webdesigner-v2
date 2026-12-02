import type { ImageMedia } from "@/spec";
import {
  altFromFileName,
  uploadImage,
  type MediaFailure,
} from "./media-upload";

export { altFromFileName };
import type { MediaHost } from "./media-types";

/**
 * Uploading a logo in one step (P3.19): the file's name is the alt text, so
 * there is nothing to type. Same storage rules as every library file.
 */

export type LogoUploadResult =
  | { ok: true; item: ImageMedia }
  | { ok: false; reason: MediaFailure; limitBytes?: number };

export async function uploadLogoFile(
  host: MediaHost,
  file: File,
  id: string,
): Promise<LogoUploadResult> {
  return uploadImage(host, { file, alt: altFromFileName(file.name) }, id);
}
