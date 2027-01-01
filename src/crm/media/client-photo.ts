import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProofPhoto } from "@/spec";
import type { Database } from "@/types/database.types";
import type { GenerationActor } from "../generation/actor";
import { getOrganisationSettings } from "../organisation-settings-repository";
import {
  CLIENT_LOGO_TYPES,
  clientUploadCompany,
  readBack,
  usedSlots,
  type ClientPrepareOutcome,
} from "./client-logo";
import { FREE_STORAGE_BYTES, checkUpload, uploadLimitBytes } from "./limits";
import {
  EXTENSION,
  MEDIA_BUCKET,
  companyPrefix,
  isCompanyPath,
  publicUrl,
} from "./paths";
import { orgStorageUsage, prepareRequestSchema } from "./uploads";
import { verifyRequestSchema, type VerifyOutcome } from "./verify";

/**
 * A client's photos in the questionnaire (P3.25b), the same safeguards as the
 * client's logo (X.32). A client can never write to storage under the
 * policies, so the only way in is a signed address made here with the server's
 * key:
 *
 * - the person: an administrator, or someone assigned to the company, and only
 *   while the company has no live site (`clientUploadCompany`, shared with the
 *   logo);
 * - the name: built here, `.../company/<company>/client-photo/<slot>/photo.<ext>`,
 *   never from the browser's file name. Slots 1 to 12 are the stored photos, so
 *   a thirteenth is refused, which is the limit on signing (what is stored is
 *   what is counted; nothing has to be remembered). A site shows at most six,
 *   so the rest are replaced or unused photos;
 * - the file: PNG, JPEG or WebP, at most 5 MB (and the organisation's limit if
 *   lower), the free 1 GB storage cap checked before signing, the stored file
 *   read back (`verifyClientPhoto`, type, size, extension, first bytes) and
 *   read back once more when the answers are sent (`readBackClientPhotos`), so a
 *   client that skips the second call is still checked. A file that fails is
 *   removed.
 *
 * "Remove Photo" in the form only takes the photo out of the answers; nothing a
 * client does deletes a stored file.
 */

export const CLIENT_PHOTO_TYPES = CLIENT_LOGO_TYPES;
/** A hard 5 MB, whatever the organisation allows. */
export const CLIENT_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
/** How many photos a company may store before the person is told to ask the team. */
export const CLIENT_PHOTO_SLOTS = 12;
const FOLDER = "client-photo";

/** `org/<org>/company/<company>/client-photo/`, or `null` for an id that is not a UUID. */
export function clientPhotoPrefix(
  organisationId: string,
  companyId: string,
): string | null {
  const prefix = companyPrefix(organisationId, companyId);
  return prefix && `${prefix}${FOLDER}/`;
}

/** The name of the photo in a slot, or `null` for a type or slot that is not allowed. */
export function clientPhotoPath(
  organisationId: string,
  companyId: string,
  slot: number,
  contentType: string,
): string | null {
  const prefix = clientPhotoPrefix(organisationId, companyId);
  const extension = EXTENSION[contentType];
  if (
    !prefix ||
    !extension ||
    !CLIENT_PHOTO_TYPES.includes(contentType) ||
    !Number.isInteger(slot) ||
    slot < 1 ||
    slot > CLIENT_PHOTO_SLOTS
  ) {
    return null;
  }
  const path = `${prefix}${slot}/photo.${extension}`;
  return isCompanyPath(organisationId, companyId, path) ? path : null;
}

/** True for a file of this company's client-photo folder: `<slot>/photo.<ext>`. */
export function isClientPhotoPath(
  organisationId: string,
  companyId: string,
  path: string,
): boolean {
  const prefix = clientPhotoPrefix(organisationId, companyId);
  if (!prefix || !isCompanyPath(organisationId, companyId, path)) return false;
  return /^[1-9]\d*\/photo\.(?:png|jpg|webp)$/.test(path.slice(prefix.length));
}

/** The name behind a public address of one of this company's client photos, or `null`. */
export function clientPhotoPathFromUrl(
  apiUrl: string,
  organisationId: string,
  companyId: string,
  url: string,
): string | null {
  const start = publicUrl(apiUrl, "");
  if (!url.startsWith(start)) return null;
  const path = url.slice(start.length);
  return isClientPhotoPath(organisationId, companyId, path) ? path : null;
}

/** The first step of a client's photo upload: one file, signed under the company's own folder. */
export async function prepareClientPhoto(
  actor: GenerationActor,
  target: unknown,
  request: unknown,
  apiUrl: string,
): Promise<ClientPrepareOutcome> {
  const parsed = prepareRequestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { kind, files } = parsed.data;
  if (kind !== "image" || files.length !== 1) {
    return { ok: false, reason: "invalid" };
  }
  const [photo] = files;

  const companyId = await clientUploadCompany(actor, target);
  if (!companyId) return { ok: false, reason: "failed" };

  let limitBytes: number;
  try {
    const settings = await getOrganisationSettings(
      actor.db,
      actor.organisationId,
    );
    limitBytes = Math.min(
      uploadLimitBytes(settings.limits.maxUploadMb),
      CLIENT_PHOTO_MAX_BYTES,
    );
  } catch {
    return { ok: false, reason: "failed" };
  }
  const check = checkUpload(photo!, "image", limitBytes);
  if (!check.ok || !CLIENT_PHOTO_TYPES.includes(photo!.type)) {
    return {
      ok: false,
      reason: check.ok ? "type" : check.reason,
      limitBytes,
      file: 0,
    };
  }

  const prefix = clientPhotoPrefix(actor.organisationId, companyId);
  if (!prefix) return { ok: false, reason: "failed" };
  let slot = 0;
  try {
    const used = await usedSlots(actor.db, prefix);
    for (let n = 1; n <= CLIENT_PHOTO_SLOTS && !slot; n += 1) {
      if (!used.has(n)) slot = n;
    }
    if (!slot) return { ok: false, reason: "limit" };
    const stored = await orgStorageUsage(actor.db, actor.organisationId);
    if (stored + photo!.size > FREE_STORAGE_BYTES) {
      return { ok: false, reason: "storage-full", limitBytes };
    }
  } catch {
    return { ok: false, reason: "failed" };
  }

  const path = clientPhotoPath(
    actor.organisationId,
    companyId,
    slot,
    photo!.type,
  );
  if (!path) return { ok: false, reason: "invalid" };
  const { data, error } = await actor.db.storage
    .from(MEDIA_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) return { ok: false, reason: "failed" };
  return {
    ok: true,
    uploads: [
      { path, signedUrl: data.signedUrl, publicUrl: publicUrl(apiUrl, path) },
    ],
    limitBytes,
  };
}

/** The second step of a client's photo upload: read what was stored back. */
export async function verifyClientPhoto(
  actor: GenerationActor,
  target: unknown,
  request: unknown,
): Promise<VerifyOutcome> {
  const parsed = verifyRequestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { paths } = parsed.data;
  const companyId = await clientUploadCompany(actor, target);
  if (!companyId) return { ok: false, reason: "failed" };
  if (
    !paths.every((path) =>
      isClientPhotoPath(actor.organisationId, companyId, path),
    )
  ) {
    return { ok: false, reason: "invalid" };
  }
  return readBack(actor.db, paths, CLIENT_PHOTO_MAX_BYTES, CLIENT_PHOTO_TYPES);
}

/**
 * The last check, when the answers are sent: every photo must be a client
 * photo of this company, stored at the address the answers give (each stored
 * file used once), and must read back as a picture of at most 5 MB. Anything
 * else, such as an address the client typed into the request, is refused. A
 * stored file that fails is removed.
 */
export async function readBackClientPhotos(
  db: SupabaseClient<Database>,
  input: {
    organisationId: string;
    companyId: string;
    apiUrl: string | undefined;
  },
  photos: readonly ProofPhoto[],
): Promise<boolean> {
  const { organisationId, companyId, apiUrl } = input;
  if (!apiUrl) return false;
  const paths = photos.map((photo) =>
    clientPhotoPathFromUrl(apiUrl, organisationId, companyId, photo.url),
  );
  if (paths.some((path) => path === null)) return false;
  const names = paths as string[];
  if (new Set(names).size !== names.length) return false;
  return (await readBack(db, names, CLIENT_PHOTO_MAX_BYTES, CLIENT_PHOTO_TYPES))
    .ok;
}
