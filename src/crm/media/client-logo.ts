import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { UploadedLogo } from "@/spec";
import type { Database } from "@/types/database.types";
import { getCompanyAccess } from "../access";
import type { GenerationActor } from "../generation/actor";
import { getOrganisationSettings } from "../organisation-settings-repository";
import { FREE_STORAGE_BYTES, checkUpload, uploadLimitBytes } from "./limits";
import {
  EXTENSION,
  MEDIA_BUCKET,
  companyPrefix,
  isCompanyPath,
  publicUrl,
} from "./paths";
import {
  orgStorageUsage,
  prepareRequestSchema,
  type PrepareOutcome,
} from "./uploads";
import {
  checkStoredFile,
  removeStored,
  verifyRequestSchema,
  type VerifyOutcome,
} from "./verify";

/**
 * A client's logo in the questionnaire (X.32). A client can never write to
 * storage under the policies (`media_insert` is for an administrator and a
 * team member), so the only way in is a signed address made here with the
 * server's key. Everything the policies would have said is said here:
 *
 * - the person: an administrator, or someone assigned to the company, and
 *   only while the company has not sent its answers (one logo per
 *   questionnaire);
 * - the name: built here, `.../company/<company>/client-logo/<slot>/logo.<ext>`
 *   (and `icon.png`), never from the browser's file name. Slots 1 to 3 are the
 *   attempts: a fourth stored logo is refused, which is the limit on signing
 *   (what is stored is what is counted, nothing has to be remembered);
 * - the file: PNG, JPEG or WebP, at most 2 MB (and the organisation's limit
 *   if lower), checked when signing and again by reading the stored file back
 *   (`verifyClientLogo`), and once more when the answers are sent
 *   (`readBackClientLogo`), so a client that skips the second call is still
 *   checked. A file that fails is removed.
 *
 * "Remove Logo" in the form only takes the logo out of the answers; nothing a
 * client does deletes a stored file.
 */

export const CLIENT_LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
/** A hard 2 MB, whatever the organisation allows. */
export const CLIENT_LOGO_MAX_BYTES = 2 * 1024 * 1024;
/** How many logos a company may store before the person is told to ask the team. */
export const CLIENT_LOGO_ATTEMPTS = 3;
const FOLDER = "client-logo";

/** `org/<org>/company/<company>/client-logo/`, or `null` for an id that is not a UUID. */
export function clientLogoPrefix(
  organisationId: string,
  companyId: string,
): string | null {
  const prefix = companyPrefix(organisationId, companyId);
  return prefix && `${prefix}${FOLDER}/`;
}

/** The name of the logo or its icon in an attempt slot, or `null` for a type or slot that is not allowed. */
export function clientLogoPath(
  organisationId: string,
  companyId: string,
  slot: number,
  role: "logo" | "icon",
  contentType: string,
): string | null {
  const prefix = clientLogoPrefix(organisationId, companyId);
  const extension = EXTENSION[contentType];
  if (
    !prefix ||
    !extension ||
    !CLIENT_LOGO_TYPES.includes(contentType) ||
    !Number.isInteger(slot) ||
    slot < 1 ||
    slot > CLIENT_LOGO_ATTEMPTS
  ) {
    return null;
  }
  const path = `${prefix}${slot}/${role}.${extension}`;
  return isCompanyPath(organisationId, companyId, path) ? path : null;
}

/** True for a file of this company's client-logo folder: `<slot>/logo|icon.<ext>`. */
export function isClientLogoPath(
  organisationId: string,
  companyId: string,
  path: string,
): boolean {
  const prefix = clientLogoPrefix(organisationId, companyId);
  if (!prefix || !isCompanyPath(organisationId, companyId, path)) return false;
  return new RegExp(`^[1-9]\\d*/(?:logo|icon)\\.(?:png|jpg|webp)$`).test(
    path.slice(prefix.length),
  );
}

/** The name behind a public address of one of this company's client logos, or `null`. */
export function clientLogoPathFromUrl(
  apiUrl: string,
  organisationId: string,
  companyId: string,
  url: string,
): string | null {
  const start = publicUrl(apiUrl, "");
  if (!url.startsWith(start)) return null;
  const path = url.slice(start.length);
  return isClientLogoPath(organisationId, companyId, path) ? path : null;
}

const targetSchema = z.strictObject({ companyId: z.uuid() });

/**
 * The company the person may add a logo for, or `null`: they must be an
 * administrator or assigned to it, and it must not have sent its answers yet.
 */
export async function clientUploadCompany(
  actor: GenerationActor,
  target: unknown,
): Promise<string | null> {
  const parsed = targetSchema.safeParse(target);
  if (!parsed.success) return null;
  const { companyId } = parsed.data;
  try {
    const company = await actor.db
      .from("companies")
      .select("id")
      .eq("id", companyId)
      .eq("organisation_id", actor.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (company.error || !company.data) return null;
    const access = await getCompanyAccess(actor.db, {
      organisationId: actor.organisationId,
      companyId,
      userId: actor.authorId,
    });
    if (!access || !(access.role === "admin" || access.assigned)) return null;
    const sites = await actor.db
      .from("sites")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("organisation_id", actor.organisationId)
      .is("archived_at", null);
    if (sites.error || (sites.count ?? 0) > 0) return null;
    return companyId;
  } catch {
    return null;
  }
}

/** Slots with a stored file: the folder names under a client upload folder (`client-logo/`, `client-photo/`). */
export async function usedSlots(
  db: SupabaseClient<Database>,
  prefix: string,
): Promise<Set<number>> {
  const { data, error } = await db.storage
    .from(MEDIA_BUCKET)
    .list(prefix.slice(0, -1), { limit: 100 });
  if (error) throw error;
  return new Set((data ?? []).map((entry) => Number(entry.name)));
}

export type ClientPrepareOutcome =
  PrepareOutcome | { ok: false; reason: "limit" };

export async function prepareClientLogo(
  actor: GenerationActor,
  target: unknown,
  request: unknown,
  apiUrl: string,
): Promise<ClientPrepareOutcome> {
  const parsed = prepareRequestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { kind, files } = parsed.data;
  if (kind !== "image" || files.length > 2) {
    return { ok: false, reason: "invalid" };
  }
  const [logo, icon] = files;
  if (icon && icon.type !== "image/png") {
    return { ok: false, reason: "invalid" };
  }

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
      CLIENT_LOGO_MAX_BYTES,
    );
  } catch {
    return { ok: false, reason: "failed" };
  }
  for (const [index, file] of files.entries()) {
    const check = checkUpload(file, "image", limitBytes);
    const allowed = CLIENT_LOGO_TYPES.includes(file.type);
    if (!check.ok || !allowed) {
      return {
        ok: false,
        reason: check.ok ? "type" : check.reason,
        limitBytes,
        file: index,
      };
    }
  }

  const prefix = clientLogoPrefix(actor.organisationId, companyId);
  if (!prefix) return { ok: false, reason: "failed" };
  let slot = 0;
  try {
    const used = await usedSlots(actor.db, prefix);
    for (let n = 1; n <= CLIENT_LOGO_ATTEMPTS && !slot; n += 1) {
      if (!used.has(n)) slot = n;
    }
    if (!slot) return { ok: false, reason: "limit" };
    const incoming = files.reduce((sum, file) => sum + file.size, 0);
    const stored = await orgStorageUsage(actor.db, actor.organisationId);
    if (stored + incoming > FREE_STORAGE_BYTES) {
      return { ok: false, reason: "storage-full", limitBytes };
    }
  } catch {
    return { ok: false, reason: "failed" };
  }

  const uploads = [];
  for (const [index, file] of [logo!, ...(icon ? [icon] : [])].entries()) {
    const path = clientLogoPath(
      actor.organisationId,
      companyId,
      slot,
      index === 0 ? "logo" : "icon",
      file.type,
    );
    if (!path) return { ok: false, reason: "invalid" };
    const { data, error } = await actor.db.storage
      .from(MEDIA_BUCKET)
      .createSignedUploadUrl(path);
    if (error || !data) return { ok: false, reason: "failed" };
    uploads.push({
      path,
      signedUrl: data.signedUrl,
      publicUrl: publicUrl(apiUrl, path),
    });
  }
  return { ok: true, uploads, limitBytes };
}

/** Read the named files back as client uploads; a file that fails removes them all. */
export async function readBack(
  db: SupabaseClient<Database>,
  paths: string[],
  maxBytes: number = CLIENT_LOGO_MAX_BYTES,
  types: string[] = CLIENT_LOGO_TYPES,
): Promise<VerifyOutcome> {
  let refusal: Extract<VerifyOutcome, { ok: false }> | null = null;
  try {
    for (const [file, path] of paths.entries()) {
      refusal = await checkStoredFile(db, path, file, maxBytes, types);
      if (refusal) break;
    }
  } catch {
    refusal = { ok: false, reason: "failed" };
  }
  if (!refusal) return { ok: true };
  await removeStored(db, paths);
  return refusal;
}

/** The second step of a client's logo upload: read what was stored back. */
export async function verifyClientLogo(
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
      isClientLogoPath(actor.organisationId, companyId, path),
    )
  ) {
    return { ok: false, reason: "invalid" };
  }
  return readBack(actor.db, paths);
}

/**
 * The last check, when the answers are sent: the logo (and its icon) must be
 * client logos of this company, stored at the addresses the answers give, and
 * must read back as pictures of at most 2 MB. Anything else, such as an
 * address the client typed into the request, is refused. A stored file that
 * fails is removed.
 */
export async function readBackClientLogo(
  db: SupabaseClient<Database>,
  input: {
    organisationId: string;
    companyId: string;
    apiUrl: string | undefined;
  },
  logo: UploadedLogo,
): Promise<boolean> {
  const { organisationId, companyId, apiUrl } = input;
  if (!apiUrl) return false;
  const urls = [logo.url, ...(logo.icon ? [logo.icon.url] : [])];
  const paths = urls.map((url) =>
    clientLogoPathFromUrl(apiUrl, organisationId, companyId, url),
  );
  if (paths.some((path) => path === null)) return false;
  return (await readBack(db, paths as string[])).ok;
}
