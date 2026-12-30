import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database.types";
import type { GenerationActor } from "../generation/actor";
import { getOrganisationSettings } from "../organisation-settings-repository";
import { MAX_CAPTION_BYTES, uploadLimitBytes } from "./limits";
import { EXTENSION, MEDIA_BUCKET, isCompanyPath } from "./paths";
import { contentMatches } from "./sniff";
import { uploadCompany } from "./uploads";

/**
 * Reading back what was sent (X.3i). `prepareUploads` signs an address, and
 * the browser then sends the bytes straight to storage, so the server saw
 * neither the size nor the content: the bucket checks only the declared type
 * and its 50 MB cap. This looks at the stored files: the first bytes must be
 * what the type says (`sniffMediaType`), the name must end in that type's
 * extension, and the size must be under the organisation's limit (a caption
 * file, 1 MB). If any file in the request fails, every file of the request is
 * removed, so no half-finished upload is left behind.
 *
 * Who may ask is who may upload for the same target (`uploadCompany`), and a
 * path must be a file of that company; anything else is refused and removes
 * nothing. A client that skips this call still gets the bucket's own limits:
 * it is a check for honest mistakes and for the editor's flow, not a gate a
 * hostile signed-in team member must pass.
 */

export const verifyRequestSchema = z.strictObject({
  paths: z.array(z.string().max(500)).min(1).max(4),
});

export type VerifyOutcome =
  | { ok: true }
  | {
      ok: false;
      reason: "content" | "too-large" | "invalid" | "failed";
      file?: number;
      limitBytes?: number;
    };

/** How much of a file is read: enough for every signature. */
const HEAD_BYTES = 64;

interface Head {
  bytes: Uint8Array;
  contentType: string;
  size: number;
}

/** The first bytes, the stored type and the whole size of a file; `null` when it cannot be read. */
async function readHead(
  db: SupabaseClient<Database>,
  path: string,
): Promise<Head | null> {
  const signed = await db.storage.from(MEDIA_BUCKET).createSignedUrl(path, 60);
  if (signed.error || !signed.data) return null;
  const response = await fetch(signed.data.signedUrl, {
    headers: { range: `bytes=0-${HEAD_BYTES - 1}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok || !response.body) return null;
  const total = /\/(\d+)$/.exec(response.headers.get("content-range") ?? "");
  const size = Number(total?.[1] ?? response.headers.get("content-length"));
  const reader = response.body.getReader();
  const head = new Uint8Array(HEAD_BYTES);
  let length = 0;
  while (length < HEAD_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    const take = Math.min(value.length, HEAD_BYTES - length);
    head.set(value.subarray(0, take), length);
    length += take;
  }
  await reader.cancel();
  if (!Number.isFinite(size)) return null;
  return {
    bytes: head.subarray(0, length),
    contentType: (response.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase(),
    size,
  };
}

export async function verifyUploads(
  actor: GenerationActor,
  target: unknown,
  request: unknown,
): Promise<VerifyOutcome> {
  const parsed = verifyRequestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { paths } = parsed.data;

  const companyId = await uploadCompany(actor, target);
  if (!companyId) return { ok: false, reason: "failed" };
  if (
    !paths.every((path) => isCompanyPath(actor.organisationId, companyId, path))
  ) {
    return { ok: false, reason: "invalid" };
  }

  let refusal: Extract<VerifyOutcome, { ok: false }> | null = null;
  try {
    const settings = await getOrganisationSettings(
      actor.db,
      actor.organisationId,
    );
    const limitBytes = uploadLimitBytes(settings.limits.maxUploadMb);
    for (const [file, path] of paths.entries()) {
      refusal = await checkStoredFile(actor.db, path, file, limitBytes);
      if (refusal) break;
    }
  } catch {
    refusal = { ok: false, reason: "failed" };
  }
  if (!refusal) return { ok: true };

  await removeStored(actor.db, paths);
  return refusal;
}

/** Take refused files out of storage; a failure here still leaves the refusal standing. */
export async function removeStored(
  db: SupabaseClient<Database>,
  paths: string[],
): Promise<void> {
  try {
    await db.storage.from(MEDIA_BUCKET).remove(paths);
  } catch {
    // An orphan is bounded by the bucket's limits.
  }
}

/**
 * Read one stored file back: its type must be one of `types` (any accepted
 * type when absent), its name must end in that type's extension, its first
 * bytes must be what the type says, and its size must be within `limitBytes`
 * (a caption file, 1 MB). `null` when it is right, else the refusal.
 */
export async function checkStoredFile(
  db: SupabaseClient<Database>,
  path: string,
  file: number,
  limitBytes: number,
  types?: readonly string[],
): Promise<Extract<VerifyOutcome, { ok: false }> | null> {
  const head = await readHead(db, path);
  if (!head) return { ok: false, reason: "failed", file };
  const extension = EXTENSION[head.contentType];
  if (
    !extension ||
    (types && !types.includes(head.contentType)) ||
    !path.toLowerCase().endsWith(`.${extension}`) ||
    !contentMatches(head.contentType, head.bytes)
  ) {
    return { ok: false, reason: "content", file };
  }
  const cap = head.contentType === "text/vtt" ? MAX_CAPTION_BYTES : limitBytes;
  if (head.size > cap) {
    return { ok: false, reason: "too-large", file, limitBytes: cap };
  }
  return null;
}
