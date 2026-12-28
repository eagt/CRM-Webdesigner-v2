import { checkUpload } from "@/crm/media/limits";
import type { PrepareOutcome } from "@/crm/media/uploads";
import {
  parseVideoLink,
  responsiveWidths,
  type ImageMedia,
  type VideoMedia,
} from "@/spec";
import type { MediaHost } from "./media-types";

/**
 * The steps of adding a file or a link to the library (P4.4), with no
 * interface in them: check, read, make smaller copies, ask the server where
 * the files go, send them, and build the library item. Never throws: a
 * problem comes back as a `reason` the form turns into a message.
 */

export type MediaFailure =
  | "type"
  | "empty"
  | "too-large"
  | "unreadable"
  | "storage-full"
  | "signed-out"
  | "invalid"
  | "content"
  | "failed";

export type Built<T> =
  | { ok: true; item: T }
  | { ok: false; reason: MediaFailure; limitBytes?: number };

const fail = (reason: MediaFailure, limitBytes?: number) =>
  ({ ok: false, reason, limitBytes }) as const;

type Prepared = Extract<PrepareOutcome, { ok: true }>;

/** Ask for addresses, send every file; one failure stops with a reason. */
async function sendAll(
  host: MediaHost,
  kind: "image" | "video" | "captions",
  files: { file: File; width?: number }[],
): Promise<
  | { ok: true; urls: string[] }
  | { ok: false; reason: MediaFailure; limitBytes?: number }
> {
  const answer = await host.prepare({
    kind,
    files: files.map(({ file, width }) => ({
      name: file.name,
      size: file.size,
      type: file.type,
      ...(width ? { width } : {}),
    })),
  });
  if (!answer.ok) {
    const reason = answer.reason as MediaFailure;
    return fail(reason, "limitBytes" in answer ? answer.limitBytes : undefined);
  }
  const prepared: Prepared = answer;
  for (const [index, upload] of prepared.uploads.entries()) {
    let sent = false;
    try {
      sent = (await host.send(upload.signedUrl, files[index].file)).ok;
    } catch {
      sent = false;
    }
    if (!sent) return fail("failed");
  }
  if (host.verify) {
    try {
      const checked = await host.verify(prepared.uploads.map((u) => u.path));
      if (!checked.ok) {
        return fail(checked.reason as MediaFailure, checked.limitBytes);
      }
    } catch {
      return fail("failed");
    }
  }
  return { ok: true, urls: prepared.uploads.map((u) => u.publicUrl) };
}

/** "solart-gold-circle-S.png" becomes "solart gold circle S"; "Logo" when nothing readable is left. */
export function altFromFileName(name: string): string {
  const readable = name
    .replace(/\.[^.]*$/, "")
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return readable === "" ? "Logo" : readable;
}

export interface ImageInput {
  file: File;
  alt: string;
  licenceNote?: string;
}

/** Upload an image and its smaller copies, and make the library item. */
export async function uploadImage(
  host: MediaHost,
  input: ImageInput,
  id: string,
): Promise<Built<ImageMedia>> {
  const { file } = input;
  const check = checkUpload(file, "image", host.maxUploadBytes);
  if (!check.ok) return fail(check.reason, check.limitBytes);

  let size: { width: number; height: number };
  try {
    size = await host.readImage(file);
  } catch {
    return fail("unreadable");
  }
  if (!(size.width > 0 && size.height > 0)) return fail("unreadable");

  // An animated GIF would lose its animation in a copy: no copies for GIFs.
  const widths = file.type === "image/gif" ? [] : responsiveWidths(size.width);
  const copies: { file: File; width: number }[] = [];
  for (const width of widths) {
    const copy = await host.resize(file, width).catch(() => null);
    if (copy) copies.push({ file: copy, width });
  }

  const sent = await sendAll(host, "image", [{ file }, ...copies]);
  if (!sent.ok) return sent;

  const [url, ...copyUrls] = sent.urls;
  const note = input.licenceNote?.trim();
  const item: ImageMedia = {
    id,
    kind: "image",
    url,
    alt: input.alt.trim(),
    width: size.width,
    height: size.height,
    ...(copies.length
      ? {
          variants: copies.map((copy, i) => ({
            url: copyUrls[i],
            width: copy.width,
          })),
        }
      : {}),
    ...(note ? { licenceNote: note } : {}),
  };
  return { ok: true, item };
}

export interface VideoCaptionsInput {
  file: File;
  language: string;
}

export interface VideoFileInput {
  file: File;
  title: string;
  licenceNote?: string;
  captions?: VideoCaptionsInput | null;
}

/** Upload a video (and its captions file, if any) and make the library item. */
export async function uploadVideo(
  host: MediaHost,
  input: VideoFileInput,
  id: string,
): Promise<Built<VideoMedia>> {
  const { file } = input;
  const check = checkUpload(file, "video", host.maxUploadBytes);
  if (!check.ok) return fail(check.reason, check.limitBytes);
  if (input.captions) {
    const captionCheck = checkUpload(
      input.captions.file,
      "captions",
      host.maxUploadBytes,
    );
    if (!captionCheck.ok)
      return fail(captionCheck.reason, captionCheck.limitBytes);
  }

  const video = await sendAll(host, "video", [{ file }]);
  if (!video.ok) return video;
  let captions: VideoMedia["captions"];
  if (input.captions) {
    const sent = await sendAll(host, "captions", [
      { file: input.captions.file },
    ]);
    if (!sent.ok) return sent;
    captions = [{ language: input.captions.language, url: sent.urls[0] }];
  }
  const note = input.licenceNote?.trim();
  const item: VideoMedia = {
    id,
    kind: "video",
    source: {
      type: "upload",
      url: video.urls[0],
      mimeType: file.type as "video/mp4" | "video/webm",
    },
    title: input.title.trim(),
    ...(captions ? { captions } : {}),
    ...(note ? { licenceNote: note } : {}),
  };
  return { ok: true, item };
}

export interface VideoLinkInput {
  address: string;
  title: string;
  licenceNote?: string;
  captions?: VideoCaptionsInput | null;
}

const FILE_TYPES: Record<string, "video/mp4" | "video/webm"> = {
  mp4: "video/mp4",
  webm: "video/webm",
};

/** What kind of address this is, without any network: `embed`, `file` or `unknown`. */
export function classifyVideoAddress(
  address: string,
):
  | { kind: "embed" }
  | { kind: "file"; mimeType: "video/mp4" | "video/webm" }
  | { kind: "unknown" } {
  if (parseVideoLink(address)) return { kind: "embed" };
  try {
    const url = new URL(address.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return { kind: "unknown" };
    }
    const extension = url.pathname.split(".").pop()?.toLowerCase() ?? "";
    const mimeType = FILE_TYPES[extension];
    if (mimeType) return { kind: "file", mimeType };
  } catch {
    // not an address
  }
  return { kind: "unknown" };
}

/**
 * Make a library item from an address: a YouTube or Vimeo link (only the id
 * is stored) or a direct file the client hosts. Captions for a file go to our
 * storage, so the host is only needed then.
 */
export async function videoFromLink(
  host: MediaHost | null,
  input: VideoLinkInput,
  id: string,
): Promise<Built<VideoMedia>> {
  const note = input.licenceNote?.trim();
  const base = {
    id,
    kind: "video" as const,
    title: input.title.trim(),
    ...(note ? { licenceNote: note } : {}),
  };
  const link = parseVideoLink(input.address);
  if (link) {
    return {
      ok: true,
      item: { ...base, source: { type: link.type, videoId: link.videoId } },
    };
  }
  const kind = classifyVideoAddress(input.address);
  if (kind.kind !== "file") return fail("invalid");
  let captions: VideoMedia["captions"];
  if (input.captions) {
    if (!host) return fail("signed-out");
    const check = checkUpload(
      input.captions.file,
      "captions",
      host.maxUploadBytes,
    );
    if (!check.ok) return fail(check.reason, check.limitBytes);
    const sent = await sendAll(host, "captions", [
      { file: input.captions.file },
    ]);
    if (!sent.ok) return sent;
    captions = [{ language: input.captions.language, url: sent.urls[0] }];
  }
  return {
    ok: true,
    item: {
      ...base,
      source: {
        type: "url",
        url: input.address.trim(),
        mimeType: kind.mimeType,
      },
      ...(captions ? { captions } : {}),
    },
  };
}
