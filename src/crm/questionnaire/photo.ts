import type { LogoHost } from "./logo";

/**
 * Uploading one photo in the questionnaire (P3.25b), with no interface in it:
 * check the file, read its size, ask the server where it goes, send it, and
 * have the server read it back. The same steps as the logo (`logo.ts`), without
 * the tab icon. Never throws: a problem comes back as a `reason` the form turns
 * into words. Nothing here deletes a stored file.
 */

export const PHOTO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** A hard 5 MB for a client's photo; the server checks it again. */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** What the form needs from its host: the logo host's way in, without the icon. */
export type PhotoHost = Pick<
  LogoHost,
  "prepare" | "send" | "readImage" | "verify"
>;

export type PhotoFailure =
  | "type"
  | "empty"
  | "too-large"
  | "unreadable"
  | "storage-full"
  | "signed-out"
  | "invalid"
  | "content"
  | "limit"
  | "failed";

export type PhotoOutcome =
  | { ok: true; photo: { url: string; width: number; height: number } }
  | { ok: false; reason: PhotoFailure; limitBytes?: number };

export async function uploadPhoto(
  host: PhotoHost,
  file: File,
): Promise<PhotoOutcome> {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, reason: "type" };
  }
  if (file.size <= 0) return { ok: false, reason: "empty" };
  if (file.size > PHOTO_MAX_BYTES) {
    return { ok: false, reason: "too-large", limitBytes: PHOTO_MAX_BYTES };
  }

  let size: { width: number; height: number };
  try {
    size = await host.readImage(file);
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  if (!(size.width > 0 && size.height > 0)) {
    return { ok: false, reason: "unreadable" };
  }

  try {
    const answer = await host.prepare({
      kind: "image",
      files: [{ name: file.name, size: file.size, type: file.type }],
    });
    if (!answer.ok) {
      return {
        ok: false,
        reason: answer.reason as PhotoFailure,
        ...("limitBytes" in answer && answer.limitBytes !== undefined
          ? { limitBytes: answer.limitBytes }
          : {}),
      };
    }
    const [upload] = answer.uploads;
    if (!upload) return { ok: false, reason: "failed" };
    const sent = await host.send(upload.signedUrl, file);
    if (!sent.ok) return { ok: false, reason: "failed" };
    if (host.verify) {
      const read = await host.verify([upload.path]);
      if (!read.ok) {
        return {
          ok: false,
          reason: read.reason as PhotoFailure,
          ...(read.limitBytes !== undefined
            ? { limitBytes: read.limitBytes }
            : {}),
        };
      }
    }
    return {
      ok: true,
      photo: { url: upload.publicUrl, width: size.width, height: size.height },
    };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
