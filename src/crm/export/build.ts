import { z } from "zod";
import { ExportFontsError, type FontFetcher } from "@/export/fonts";
import { ExportFormsError, type FormProblem } from "@/export/forms";
import { httpMediaFetcher } from "@/export/media-fetch";
import type { MediaFetcher } from "@/export/media";
import { buildExportPackage, type ExportPackage } from "@/export/package";
import { mayViewCompany } from "../portal/companies";
import type { Viewer } from "../portal/viewer";
import { getSite } from "../site-repository";
import { exportStatus } from "./export-access";

/**
 * Building the export of one site for a person (P9.8b): who may, which site,
 * the package. The screen's check and the download route both come here, so
 * they cannot disagree. Nothing is written: the audit row (`recordExport`) is
 * the route's job, before it sends a byte.
 *
 * Only an administrator, or a client while an administrator has opened access,
 * may export (`exportStatus`; the database holds the same rule for the audit
 * row). Outcomes never throw.
 */

export type BuildFailure =
  | "invalid"
  | "not_found"
  | "not_allowed"
  | "failed"
  /** A font could not be fetched (P9.10): the export is not made. */
  | "fonts";
export type BuildOutcome =
  | {
      ok: true;
      pkg: ExportPackage;
      siteName: string;
      /** The version that was exported (the site's latest). */
      version: number;
    }
  | { ok: false; code: BuildFailure }
  /** A form would not work without our servers: fix it in the editor. */
  | { ok: false; code: "forms"; problems: readonly FormProblem[] };

export interface BuildDeps {
  sectionCss: readonly string[];
  /** Where media are read from; the route passes `httpMediaFetcher`. */
  fetcher: MediaFetcher;
  /** Where fonts are read from; the route passes `httpFontFetcher()`. */
  fontFetcher: FontFetcher;
  /** For tests. */
  build?: typeof buildExportPackage;
}

const request = z.strictObject({ companyId: z.uuid(), siteId: z.uuid() });

export async function buildSiteExport(
  viewer: Viewer,
  input: unknown,
  deps: BuildDeps,
): Promise<BuildOutcome> {
  const parsed = request.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const { companyId, siteId } = parsed.data;
  try {
    if (!(await mayViewCompany(viewer, companyId))) {
      return { ok: false, code: "not_found" };
    }
    const status = await exportStatus(viewer, { companyId });
    if (!status.ok) {
      return {
        ok: false,
        code: status.code === "failed" ? "failed" : "not_found",
      };
    }
    if (!status.status.mayExport) return { ok: false, code: "not_allowed" };

    const live = await viewer.db
      .from("sites")
      .select("id")
      .eq("id", siteId)
      .eq("company_id", companyId)
      .eq("organisation_id", viewer.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (live.error) return { ok: false, code: "failed" };
    if (!live.data) return { ok: false, code: "not_found" };

    const site = await getSite(viewer.db, {
      organisationId: viewer.organisationId,
      siteId,
    });
    const pkg = await (deps.build ?? buildExportPackage)(site.current.spec, {
      sectionCss: [...deps.sectionCss],
      fetcher: deps.fetcher,
      fontFetcher: deps.fontFetcher,
    });
    return {
      ok: true,
      pkg,
      siteName: site.current.spec.meta.name,
      version: site.current.version,
    };
  } catch (error) {
    if (error instanceof ExportFontsError) return { ok: false, code: "fonts" };
    if (error instanceof ExportFormsError) {
      return { ok: false, code: "forms", problems: error.problems };
    }
    return { ok: false, code: "failed" };
  }
}

/** The fetcher the app uses: the media library's origin, guarded (P9.2). */
export function appMediaFetcher(origin: string): MediaFetcher {
  return httpMediaFetcher({ origin });
}
