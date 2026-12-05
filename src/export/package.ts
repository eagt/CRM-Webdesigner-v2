import { parseSiteSpec } from "@/renderer/html";
import {
  exportMedia,
  fetchExportMedia,
  isLargePackage,
  packageSize,
  type MediaBytes,
  type MediaFetcher,
} from "./media";
import {
  buildStaticSite,
  type ExportFile,
  type StaticSiteOptions,
} from "./static-site";

/**
 * The static site with its media (P9.2): the pages and stylesheet of
 * `buildStaticSite`, the media files' bytes, the package's total size and
 * whether the export screen should warn that it is large (P9.8 shows it).
 * Only `fetcher` reads anything; the zip is P9.8's.
 */
export interface ExportPackage {
  files: ExportFile[];
  media: MediaBytes[];
  totalBytes: number;
  large: boolean;
}

export interface ExportPackageOptions extends StaticSiteOptions {
  fetcher: MediaFetcher;
}

export async function buildExportPackage(
  input: unknown,
  options: ExportPackageOptions,
): Promise<ExportPackage> {
  const spec = parseSiteSpec(input);
  const files = buildStaticSite(spec, options);
  const media = await fetchExportMedia(exportMedia(spec), options.fetcher);
  const totalBytes = packageSize(files, media);
  return { files, media, totalBytes, large: isLargePackage(totalBytes) };
}
