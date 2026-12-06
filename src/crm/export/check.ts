import { readSectionCss } from "@/renderer/section-css";
import { httpFontFetcher } from "@/export/fonts-fetch";
import type { FormProblem } from "@/export/forms";
import type { Viewer } from "../portal/viewer";
import { appMediaFetcher, buildSiteExport, type BuildDeps } from "./build";
import { exportMediaOrigin, exportTestOrigin } from "./origin";

/**
 * The export screen's "Check Export" (P9.8b): builds the package for a person
 * and says what is in it, without sending any of it and without writing the
 * audit row. Pages Router routes only (`src/pages/api/export`): it reaches
 * `react-dom/server` through `build.ts`, which an App Router file may not.
 */
export type CheckExportOutcome =
  | {
      ok: true;
      siteName: string;
      version: number;
      fileCount: number;
      mediaCount: number;
      totalBytes: number;
      large: boolean;
    }
  | {
      ok: false;
      code: "invalid" | "not_found" | "not_allowed" | "failed" | "fonts";
    }
  | { ok: false; code: "forms"; problems: FormProblem[] };

/** The section CSS from disk and the media library's origin; `null` when no origin is configured. */
export function defaultBuildDeps(): BuildDeps | null {
  const origin = exportMediaOrigin();
  if (!origin) return null;
  return {
    sectionCss: readSectionCss(),
    fetcher: appMediaFetcher(origin),
    fontFetcher: httpFontFetcher({
      testOrigin: exportTestOrigin() ?? undefined,
    }),
  };
}

export async function checkSiteExport(
  viewer: Viewer,
  request: unknown,
  deps: BuildDeps | null = defaultBuildDeps(),
): Promise<CheckExportOutcome> {
  if (!deps) return { ok: false, code: "failed" };
  const out = await buildSiteExport(viewer, request, deps);
  if (!out.ok) {
    return out.code === "forms"
      ? { ok: false, code: "forms", problems: [...out.problems] }
      : out;
  }
  return {
    ok: true,
    siteName: out.siteName,
    version: out.version,
    fileCount: out.pkg.files.length,
    mediaCount: out.pkg.media.length,
    totalBytes: out.pkg.totalBytes,
    large: out.pkg.large,
  };
}
