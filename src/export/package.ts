import { migrateSpec } from "@/spec";
import {
  exportMedia,
  fetchExportMedia,
  isLargePackage,
  packageSize,
  type MediaBytes,
  type MediaFetcher,
} from "./media";
import { exportBlogFiles } from "./blog";
import {
  assertFormsPostToThirdParty,
  checkExportForms,
  type ExportForm,
} from "./forms";
import { exportReadme } from "./readme";
import { exportRedirectFiles } from "./redirects";
import { exportSpecFiles } from "./spec-json";
import {
  buildStaticSite,
  type ExportFile,
  type StaticSiteOptions,
} from "./static-site";

/**
 * The export package: the static site (`files`, paths from the site folder:
 * pages and stylesheet of `buildStaticSite`, then the host redirect files of
 * P9.5), the media files' bytes (P9.2, also in the site folder), the data
 * files (P9.3, paths from the package's root: `data/spec.json`,
 * `data/media-files.json`, the blog of P9.4, then `data/redirects.csv`), the total size and
 * whether the export screen should warn that it is large (P9.8 shows it), and
 * the site's forms (P9.6: page file, endpoint; for the README and the screen
 * of P9.8), and the README (P9.7: `README.md` at the package root, beside the
 * site folder and `data/`). A form that would post to our servers, the site's own
 * domain or a relative address stops the build with an `ExportFormsError`.
 * Only `fetcher` reads anything; the zip is P9.8's.
 */
export interface ExportPackage {
  files: ExportFile[];
  media: MediaBytes[];
  data: ExportFile[];
  totalBytes: number;
  large: boolean;
  forms: ExportForm[];
  readme: ExportFile;
}

export interface ExportPackageOptions extends StaticSiteOptions {
  fetcher: MediaFetcher;
}

export async function buildExportPackage(
  input: unknown,
  options: ExportPackageOptions,
): Promise<ExportPackage> {
  const spec = migrateSpec(input);
  const redirects = exportRedirectFiles(spec);
  const files = [...buildStaticSite(spec, options), ...redirects.site];
  // Checked before any media is fetched, so a bad form fails fast (P9.6).
  const forms = checkExportForms(files, spec);
  assertFormsPostToThirdParty(forms);
  const data = [
    ...exportSpecFiles(spec),
    ...exportBlogFiles(spec),
    ...redirects.data,
  ];
  const media = await fetchExportMedia(exportMedia(spec), options.fetcher);
  const readme = exportReadme(spec, { files, data, forms: forms.forms });
  const totalBytes = packageSize([...files, ...data, readme], media);
  return {
    files,
    media,
    data,
    totalBytes,
    large: isLargePackage(totalBytes),
    forms: forms.forms,
    readme,
  };
}
