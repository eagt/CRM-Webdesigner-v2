import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database.types";
import { getOrganisationSettings } from "../organisation-settings-repository";
import {
  FREE_STORAGE_BYTES,
  checkUpload,
  uploadLimitBytes,
  type UploadRefusal,
} from "./limits";
import { MEDIA_BUCKET, buildMediaPath, orgPrefix } from "./paths";

/**
 * Server side of an upload (P4.4). The browser never chooses where a file
 * goes: it says what it wants to send, and this returns a one-use signed
 * address for a path built here from the actor's own organisation. The
 * limits are checked here too, not only in the form.
 *
 * Until sign-in exists (P5.1) the browser has no session of its own, so it
 * cannot upload under the storage policies. A signed address made by the
 * server is the way in; once P5.1 lands the editor may upload directly with
 * the signed-in user's token and these policies decide.
 */

export const prepareRequestSchema = z.strictObject({
  kind: z.enum(["image", "video", "captions"]),
  files: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(255),
        size: z.number().int().min(0),
        type: z.string().max(100),
        /** Set for a smaller copy of an image. */
        width: z.number().int().min(1).max(10000).optional(),
      }),
    )
    .min(1)
    .max(4),
});

export type PrepareRequest = z.infer<typeof prepareRequestSchema>;

export interface PreparedUpload {
  path: string;
  /** Where to PUT the file (valid once, for 2 hours). */
  signedUrl: string;
  /** Where the stored file is served from. */
  publicUrl: string;
}

export type PrepareRefusal =
  UploadRefusal | "invalid" | "storage-full" | "failed";

export type PrepareOutcome =
  | { ok: true; uploads: PreparedUpload[]; limitBytes: number }
  | { ok: false; reason: PrepareRefusal; limitBytes?: number; file?: number };

export interface MediaActor {
  db: SupabaseClient<Database>;
  organisationId: string;
}

/** Bytes stored under the organisation's prefix (one level of folders deep, as `buildMediaPath` makes them). */
export async function orgStorageUsage(
  db: SupabaseClient<Database>,
  organisationId: string,
): Promise<number> {
  const prefix = orgPrefix(organisationId);
  if (!prefix) return 0;
  const bucket = db.storage.from(MEDIA_BUCKET);
  let total = 0;
  const folders: string[] = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const { data } = await bucket.list(prefix.slice(0, -1), {
      limit: 100,
      offset,
    });
    if (!data || data.length === 0) break;
    for (const entry of data) {
      if (entry.id) total += Number(entry.metadata?.size ?? 0);
      else folders.push(`${prefix}${entry.name}`);
    }
    if (data.length < 100) break;
  }
  for (const folder of folders) {
    const { data } = await bucket.list(folder, { limit: 100 });
    for (const entry of data ?? []) total += Number(entry.metadata?.size ?? 0);
  }
  return total;
}

export async function prepareUploads(
  actor: MediaActor,
  request: unknown,
  apiUrl: string,
): Promise<PrepareOutcome> {
  const parsed = prepareRequestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { kind, files } = parsed.data;

  let limitBytes: number;
  try {
    const settings = await getOrganisationSettings(
      actor.db,
      actor.organisationId,
    );
    limitBytes = uploadLimitBytes(settings.limits.maxUploadMb);
  } catch {
    return { ok: false, reason: "failed" };
  }

  for (const [index, file] of files.entries()) {
    const check = checkUpload(file, kind, limitBytes);
    if (!check.ok) {
      return {
        ok: false,
        reason: check.reason,
        limitBytes: check.limitBytes,
        file: index,
      };
    }
  }

  const incoming = files.reduce((sum, file) => sum + file.size, 0);
  try {
    const used = await orgStorageUsage(actor.db, actor.organisationId);
    if (used + incoming > FREE_STORAGE_BYTES) {
      return { ok: false, reason: "storage-full", limitBytes };
    }
  } catch {
    return { ok: false, reason: "failed" };
  }

  const unique = randomUUID();
  const uploads: PreparedUpload[] = [];
  for (const file of files) {
    const path = buildMediaPath({
      organisationId: actor.organisationId,
      fileName: file.name,
      contentType: file.type,
      unique,
      width: file.width,
    });
    if (!path) return { ok: false, reason: "invalid" };
    const { data, error } = await actor.db.storage
      .from(MEDIA_BUCKET)
      .createSignedUploadUrl(path);
    if (error || !data) return { ok: false, reason: "failed" };
    uploads.push({
      path,
      signedUrl: data.signedUrl,
      publicUrl: `${apiUrl.replace(/\/+$/, "")}/storage/v1/object/public/${MEDIA_BUCKET}/${path}`,
    });
  }
  return { ok: true, uploads, limitBytes };
}
