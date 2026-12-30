import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database.types";
import type { GenerationActor } from "../generation/actor";
import { mayStartWriting } from "../generation/permission";
import { loadSaveRights } from "../save-permission";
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
 * The person is checked first (X.3b): a signed address is made with the
 * server's key, which the storage policies do not apply to, so only an
 * administrator or a team member assigned to the company the files are for
 * is given one. Never a client. The path is under that company (X.3c).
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

/** What the files are for: a site, a company, or (`null`) the actor's own company. */
const uploadTargetSchema = z.union([
  z.strictObject({ siteId: z.uuid() }),
  z.strictObject({ companyId: z.uuid() }),
  z.null(),
]);

export type UploadTarget = z.infer<typeof uploadTargetSchema>;

/** The company the files go under, or `null` when the person may not upload for `target`. */
export async function uploadCompany(
  actor: GenerationActor,
  target: unknown,
): Promise<string | null> {
  const parsed = uploadTargetSchema.safeParse(target);
  if (!parsed.success) return null;
  const person = {
    organisationId: actor.organisationId,
    userId: actor.authorId,
  };
  try {
    if (parsed.data && "siteId" in parsed.data) {
      const loaded = await loadSaveRights(actor.db, {
        ...person,
        siteId: parsed.data.siteId,
      });
      if (loaded.kind !== "ok") return null;
      const { role, assigned } = loaded.rights;
      return role === "admin" || (role === "team" && assigned)
        ? loaded.companyId
        : null;
    }
    const companyId = parsed.data?.companyId ?? actor.companyId;
    return (await mayStartWriting(actor.db, { ...person, companyId }))
      ? companyId
      : null;
  } catch {
    return null;
  }
}

/**
 * How deep a file can lie under `org/<organisation_id>`:
 * `company/<company_id>/client-logo/<slot>/<file>` (X.32) is the deepest; the
 * usual `company/<company_id>/<unique>/<file>` is one less, and a file under an
 * older name is two deep.
 */
const MAX_FOLDER_DEPTH = 4;

/**
 * Bytes stored under the organisation's prefix, over all its companies. `db`
 * must be able to list all of them: the server's client, because a team
 * member's own client only sees the companies they are on.
 */
export async function orgStorageUsage(
  db: SupabaseClient<Database>,
  organisationId: string,
): Promise<number> {
  const prefix = orgPrefix(organisationId);
  if (!prefix) return 0;
  const bucket = db.storage.from(MEDIA_BUCKET);
  async function under(folder: string, depth: number): Promise<number> {
    let total = 0;
    for (let offset = 0; offset < 5000; offset += 100) {
      const { data } = await bucket.list(folder, { limit: 100, offset });
      if (!data || data.length === 0) break;
      for (const entry of data) {
        if (entry.id) total += Number(entry.metadata?.size ?? 0);
        else if (depth < MAX_FOLDER_DEPTH) {
          total += await under(`${folder}/${entry.name}`, depth + 1);
        }
      }
      if (data.length < 100) break;
    }
    return total;
  }
  return under(prefix.slice(0, -1), 0);
}

export async function prepareUploads(
  actor: GenerationActor,
  target: unknown,
  request: unknown,
  apiUrl: string,
): Promise<PrepareOutcome> {
  const parsed = prepareRequestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { kind, files } = parsed.data;

  const companyId = await uploadCompany(actor, target);
  if (!companyId) return { ok: false, reason: "failed" };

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
      companyId,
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
