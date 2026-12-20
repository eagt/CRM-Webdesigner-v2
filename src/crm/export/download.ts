import { z } from "zod";
import { exportEntries, exportZip, zipFileName } from "@/export/zip";
import type { Viewer } from "../portal/viewer";
import { buildSiteExport, type BuildDeps } from "./build";
import { defaultBuildDeps } from "./check";
import { recordExport } from "./export-access";

/**
 * The export download (P9.8b): build the package for a person, write the
 * audit row, and only then hand over the zip. The audit row comes first, so a
 * refused export is never delivered and a delivered one is always logged. Any
 * failure is where to send the person back to (`backTo`), with the reason in
 * `?failed=`. Pages Router routes only (see `check.ts`).
 */
export type DownloadOutcome =
  | { ok: true; zip: Uint8Array; fileName: string }
  | { ok: false; backTo: string };

const request = z.strictObject({ companyId: z.uuid(), siteId: z.uuid() });

const back = (companyId: string, failed: string) =>
  `/companies/${encodeURIComponent(companyId)}/export?failed=${failed}`;

export async function downloadSiteExport(
  viewer: Viewer | null,
  input: unknown,
  deps: BuildDeps | null = defaultBuildDeps(),
): Promise<DownloadOutcome> {
  const company = z.object({ companyId: z.uuid() }).safeParse(input);
  if (!company.success) return { ok: false, backTo: "/companies" };
  const { companyId } = company.data;
  if (!viewer) return { ok: false, backTo: back(companyId, "not_found") };
  const parsed = request.safeParse({
    companyId,
    siteId: (input as { siteId?: unknown }).siteId,
  });
  if (!parsed.success) return { ok: false, backTo: back(companyId, "invalid") };
  if (!deps) return { ok: false, backTo: back(companyId, "failed") };

  const built = await buildSiteExport(viewer, parsed.data, deps);
  if (!built.ok) return { ok: false, backTo: back(companyId, built.code) };

  let zip: Uint8Array;
  let fileCount: number;
  try {
    fileCount = exportEntries(built.pkg).length;
    zip = exportZip(built.pkg);
  } catch {
    return { ok: false, backTo: back(companyId, "failed") };
  }
  const logged = await recordExport(viewer, {
    companyId,
    siteId: parsed.data.siteId,
    version: built.version,
    totalBytes: built.pkg.totalBytes,
    fileCount,
    large: built.pkg.large,
  });
  if (!logged.ok) return { ok: false, backTo: back(companyId, logged.code) };
  return { ok: true, zip, fileName: zipFileName(built.siteName) };
}
