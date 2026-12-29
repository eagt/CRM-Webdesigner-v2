import { isUsableWoff2 } from "@/export/woff2";
import type { SaveRights } from "./save-permission";
import { loadSaveRights } from "./save-permission";
import type { GenerationActor } from "./generation/actor";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getOrganisationSettings } from "./organisation-settings-repository";
import { FREE_STORAGE_BYTES, uploadLimitBytes } from "./media/limits";
import { orgStorageUsage } from "./media/uploads";
import { MEDIA_BUCKET, companyPrefix, publicUrl } from "./media/paths";
import type { FontSlot, SiteSpec } from "@/spec";

/** Every font slot a spec can hold: tokens, navbar, section styles and styled text, hidden sections included. */
function fontSlotsOf(spec: SiteSpec): FontSlot[] {
  const fonts: FontSlot[] = [
    spec.design.tokens.fonts.heading,
    spec.design.tokens.fonts.body,
  ];
  if (spec.design.navbar?.font) fonts.push(spec.design.navbar.font);
  for (const page of spec.pages)
    for (const section of page.sections) {
      if (section.style?.headingFont) fonts.push(section.style.headingFont);
      if (section.style?.bodyFont) fonts.push(section.style.bodyFont);
      for (const runs of Object.values(section.textStyles ?? {}))
        for (const run of runs) if (run.font) fonts.push(run.font);
    }
  return fonts;
}

/** The storage paths of every uploaded font file the spec names. */
export function fontPathsOf(spec: SiteSpec): Set<string> {
  const paths = new Set<string>();
  for (const font of fontSlotsOf(spec))
    if (font.file) paths.add(font.file.path);
  return paths;
}

/** Check every font reference, including hidden sections, against the tenant and storage origin. */
export function fontReferencesBelongTo(
  spec: SiteSpec,
  organisationId: string,
  storageOrigin: string | undefined,
): boolean {
  const fonts = fontSlotsOf(spec);
  return fonts.every((font) => {
    if (!font.file) return true;
    try {
      return (
        !!storageOrigin &&
        font.file.path.startsWith(`org/${organisationId}/`) &&
        new URL(font.file.url).origin === new URL(storageOrigin).origin
      );
    } catch {
      return false;
    }
  });
}

/** Uploading a font requires the same rights as changing design tokens. */
export function mayUploadFont(rights: SaveRights): boolean {
  return (
    rights.role === "admin" ||
    (rights.role === "team" &&
      rights.assigned &&
      rights.capabilities.includes("design_tokens"))
  );
}

/** Refuse without explicit confirmation, a bounded note, and a WOFF2 header. */
export function validateFontUpload(input: {
  bytes: Uint8Array;
  licenceConfirmed: boolean;
  licenceNote: string;
}): boolean {
  const note = input.licenceNote.trim();
  return (
    input.licenceConfirmed &&
    note.length > 0 &&
    note.length <= 1000 &&
    isUsableWoff2(input.bytes)
  );
}

export async function uploadFontFor(
  actor: GenerationActor,
  input: {
    siteId: string;
    bytes: Uint8Array;
    licenceConfirmed: boolean;
    licenceNote: string;
  },
  apiUrl: string,
): Promise<
  | { ok: true; file: { path: string; url: string; licenceNote: string } }
  | { ok: false }
> {
  if (
    !z.uuid().safeParse(input.siteId).success ||
    !input.licenceConfirmed ||
    !input.licenceNote.trim() ||
    input.licenceNote.trim().length > 1000
  )
    return { ok: false };
  try {
    const loaded = await loadSaveRights(actor.db, {
      organisationId: actor.organisationId,
      siteId: input.siteId,
      userId: actor.authorId,
    });
    if (loaded.kind !== "ok" || !mayUploadFont(loaded.rights))
      return { ok: false };
    if (!validateFontUpload(input)) return { ok: false };
    const settings = await getOrganisationSettings(
      actor.db,
      actor.organisationId,
    );
    if (input.bytes.length > uploadLimitBytes(settings.limits.maxUploadMb))
      return { ok: false };
    const used = await orgStorageUsage(actor.db, actor.organisationId);
    if (used + input.bytes.length > FREE_STORAGE_BYTES) return { ok: false };
    const prefix = companyPrefix(actor.organisationId, loaded.companyId);
    if (!prefix) return { ok: false };
    const path = `${prefix}${randomUUID()}/font.woff2`;
    const { error } = await actor.db.storage
      .from(MEDIA_BUCKET)
      .upload(path, input.bytes, { contentType: "font/woff2", upsert: false });
    if (error) return { ok: false };
    return {
      ok: true,
      file: {
        path,
        url: publicUrl(apiUrl, path),
        licenceNote: input.licenceNote.trim(),
      },
    };
  } catch {
    return { ok: false };
  }
}
