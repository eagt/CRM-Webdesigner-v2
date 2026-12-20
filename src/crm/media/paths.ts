/**
 * Where a media file lives in storage (P4.4, X.3c). A new file's name is
 * `org/<organisation_id>/company/<company_id>/...`, which is what the storage
 * policies scope by (`media_object_org` and `media_object_company` in the
 * migrations). This is the app's copy of that rule.
 *
 * A file stored under an older name, `org/<organisation_id>/<unique>/...`, is a
 * valid name of its organisation and of no company. Only an administrator of the
 * organisation reaches it through the API; nothing new is put there (X.30).
 */

export const MEDIA_BUCKET = "media";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SEGMENT = "[A-Za-z0-9._-]+";
const NAME = new RegExp(`^org/(${UUID})/${SEGMENT}(?:/${SEGMENT})*$`);
const MAX_PATH = 500;

/** `org/<id>/`, or `null` when `organisationId` is not a lowercase UUID. */
export function orgPrefix(organisationId: string): string | null {
  return new RegExp(`^${UUID}$`).test(organisationId)
    ? `org/${organisationId}/`
    : null;
}

/** `org/<org>/company/<company>/`, or `null` when either id is not a lowercase UUID. */
export function companyPrefix(
  organisationId: string,
  companyId: string,
): string | null {
  const prefix = orgPrefix(organisationId);
  return prefix && new RegExp(`^${UUID}$`).test(companyId)
    ? `${prefix}company/${companyId}/`
    : null;
}

/** The organisation a storage name belongs to, or `null` when the name is not a valid one. */
export function orgOfPath(path: string): string | null {
  if (path.length > MAX_PATH) return null;
  if (path.split("/").some((part) => part === "." || part === "..")) {
    return null;
  }
  return NAME.exec(path)?.[1] ?? null;
}

/** True when `path` is a valid name inside this organisation's prefix. */
export const isOrgPath = (organisationId: string, path: string): boolean =>
  orgOfPath(path) === organisationId;

/** True when `path` is a valid name of a file of this company of this organisation. */
export function isCompanyPath(
  organisationId: string,
  companyId: string,
  path: string,
): boolean {
  const prefix = companyPrefix(organisationId, companyId);
  return (
    prefix !== null &&
    path.startsWith(prefix) &&
    isOrgPath(organisationId, path)
  );
}

/** File extension (lower case, no dot) for each accepted type. */
export const EXTENSION: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "text/vtt": "vtt",
};

/** The readable part of a file name: lower case words, at most 40 characters. */
export function safeStem(fileName: string): string {
  const stem = fileName.replace(/\.[^.]*$/, "");
  const cleaned = stem
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 40)
    .replace(/-+$/, "");
  return cleaned || "file";
}

export interface PathRequest {
  organisationId: string;
  /** The company (company) the file is for. */
  companyId: string;
  /** The browser's file name; only a cleaned version of it is used. */
  fileName: string;
  contentType: string;
  /** A unique value per file (a UUID); makes the name unguessable and collision-free. */
  unique: string;
  /** Width in pixels of a smaller copy: `…-480w.webp`. */
  width?: number;
}

/**
 * `org/<id>/company/<company>/<unique>/<stem>[-<width>w].<ext>`. The extension
 * comes from the checked content type, never from the file name. Returns
 * `null` for an id, type or unique value that cannot make a valid name.
 */
export function buildMediaPath(request: PathRequest): string | null {
  const prefix = companyPrefix(request.organisationId, request.companyId);
  const extension = EXTENSION[request.contentType];
  if (!prefix || !extension || !/^[0-9a-f-]{8,64}$/.test(request.unique)) {
    return null;
  }
  const suffix = request.width ? `-${request.width}w` : "";
  const path = `${prefix}${request.unique}/${safeStem(request.fileName)}${suffix}.${extension}`;
  return isCompanyPath(request.organisationId, request.companyId, path)
    ? path
    : null;
}

/** The public address of a stored file. `apiUrl` is the company's API address. */
export function publicUrl(apiUrl: string, path: string): string {
  return `${apiUrl.replace(/\/+$/, "")}/storage/v1/object/public/${MEDIA_BUCKET}/${path}`;
}
