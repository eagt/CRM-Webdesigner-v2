import type { MediaItem } from "@/spec";
import type { MediaPatch } from "./transforms";
import type { PrepareOutcome, PrepareRequest } from "@/crm/media/uploads";

/**
 * What the media picker needs from its host (P4.4). The editor never talks to
 * storage itself: the host says how a file is sent, so the same picker works
 * with a server action today and a signed-in session later (P5.1), and a
 * test can use a fake.
 */
export interface MediaHost {
  /** Largest file accepted, in bytes (the organisation's limit, at most 50 MB). */
  maxUploadBytes: number;
  /** Bytes the organisation has stored, for the early warning; `null` when unknown. */
  usedBytes: number | null;
  /** Ask where files go. Validates and signs; never throws. */
  prepare(
    request: PrepareRequest,
  ): Promise<PrepareOutcome | { ok: false; reason: "signed-out" }>;
  /** Send one file to an address `prepare` returned. */
  send(signedUrl: string, file: Blob): Promise<{ ok: boolean }>;
  /**
   * Ask the server to read back what was sent (X.3i): it removes the files
   * and says why when the content or the size is not right. Optional: a
   * host without it (the questionnaire's logo form) skips the step.
   */
  verify?(
    paths: string[],
  ): Promise<{ ok: true } | { ok: false; reason: string; limitBytes?: number }>;
  /** The pixel size of an image file. Rejects when it cannot be read. */
  readImage(file: File): Promise<{ width: number; height: number }>;
  /** A copy of the image `width` pixels wide, or `null` when it cannot be made. */
  resize(file: File, width: number): Promise<File | null>;
}

/** The picker's view of the editor: the library, the host, and fresh ids. */
export interface MediaEnv {
  library: readonly MediaItem[];
  /** `null`: uploads are not available (the library and video links still are). */
  host: MediaHost | null;
  newId(kind: MediaItem["kind"]): string;
  /** Change a library item's details; `false` when the spec refuses them. */
  updateItem(id: string, patch: MediaPatch): boolean;
}

/** What a slot takes. */
export type Accepts = "image" | "video" | "any";

export const itemName = (item: MediaItem): string =>
  item.kind === "image" ? item.alt : item.title;
