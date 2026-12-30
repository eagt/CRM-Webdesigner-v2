import type { MediaHost } from "@/editor/media-types";
import type { UploadedLogo } from "@/spec";

/**
 * Uploading a logo in the questionnaire (P3.14), with no interface in it:
 * check the file, read its size, make the small square copy for the browser
 * tab, ask the server where both go, send them, and say where they are. Never
 * throws: a problem comes back as a `reason` the form turns into words.
 *
 * It reuses the media library's way in (`prepare` asks the server for signed
 * addresses under the organisation's own folder, `send` puts the file there),
 * so the storage rules, the free 1 GB cap and the per-file limit are the same
 * as in the editor. Only PNG, JPEG and WebP are accepted: SVG is left out on
 * purpose (it can carry script), as in the library.
 */

export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** A logo is small. The library's own per-file limit still applies on top. */
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
/** Side of the square copy made for the browser tab. */
export const ICON_SIZE = 192;

export type LogoFailure =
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

export type LogoOutcome =
  | { ok: true; logo: UploadedLogo }
  | { ok: false; reason: LogoFailure; limitBytes?: number };

/** What the form needs from its host: the media host's way in, and a square copy. */
export interface LogoHost extends Pick<MediaHost, "send" | "readImage"> {
  /** The media host's `prepare`, which a client's upload may also refuse with `limit` (X.32). */
  prepare(
    ...args: Parameters<MediaHost["prepare"]>
  ): Promise<
    Awaited<ReturnType<MediaHost["prepare"]>> | { ok: false; reason: "limit" }
  >;
  /** A square PNG of `size` pixels with the picture inside it, or `null` when it cannot be made. */
  makeIcon(file: File, size: number): Promise<File | null>;
  /**
   * The server reads the stored files back by their paths (X.32). Absent: the
   * files are kept as sent (the editor's own checks stand).
   */
  verify?(
    paths: string[],
  ): Promise<{ ok: true } | { ok: false; reason: string; limitBytes?: number }>;
}

export async function uploadLogo(
  host: LogoHost,
  file: File,
): Promise<LogoOutcome> {
  if (!(LOGO_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, reason: "type" };
  }
  if (file.size <= 0) return { ok: false, reason: "empty" };
  if (file.size > LOGO_MAX_BYTES) {
    return { ok: false, reason: "too-large", limitBytes: LOGO_MAX_BYTES };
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

  const icon = await host.makeIcon(file, ICON_SIZE).catch(() => null);
  const files = icon ? [file, icon] : [file];

  try {
    const answer = await host.prepare({
      kind: "image",
      files: files.map((f) => ({ name: f.name, size: f.size, type: f.type })),
    });
    if (!answer.ok) {
      return {
        ok: false,
        reason: answer.reason as LogoFailure,
        ...("limitBytes" in answer && answer.limitBytes !== undefined
          ? { limitBytes: answer.limitBytes }
          : {}),
      };
    }
    for (const [index, upload] of answer.uploads.entries()) {
      const sent = await host.send(upload.signedUrl, files[index]!);
      if (!sent.ok) return { ok: false, reason: "failed" };
    }
    if (host.verify) {
      const read = await host.verify(answer.uploads.map((u) => u.path));
      if (!read.ok) {
        return {
          ok: false,
          reason: read.reason as LogoFailure,
          ...(read.limitBytes !== undefined
            ? { limitBytes: read.limitBytes }
            : {}),
        };
      }
    }
    const [original, copy] = answer.uploads;
    return {
      ok: true,
      logo: {
        url: original!.publicUrl,
        width: size.width,
        height: size.height,
        ...(icon && copy
          ? {
              icon: {
                url: copy.publicUrl,
                width: ICON_SIZE,
                height: ICON_SIZE,
              },
            }
          : {}),
      },
    };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
