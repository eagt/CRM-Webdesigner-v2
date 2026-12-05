import { pageFilePath, pageSlugs, siteCss, siteSlugs } from "@/renderer";
import { parseSiteSpec, renderPageHtml } from "@/renderer/html";
import { exportMedia, mediaPathsOf } from "./media";

/**
 * The static site of a spec (P9.1): every page as the `index.html` of its
 * folder, and one stylesheet. Pure: no disk, network, clock or database. The
 * same spec and section CSS give the same files.
 */

/** One file of the export: its path from the site's root, and its text. */
export interface ExportFile {
  path: string;
  contents: string;
}

export interface StaticSiteOptions {
  /**
   * The section stylesheets, in `sectionStylesheets` order. On a build or in a
   * script, `readSectionCss()` from `@/renderer/section-css`; a deployed
   * function must ship `src/sections/**\/*.css` or pass the text another way.
   */
  sectionCss: readonly string[];
}

/** The site's one stylesheet. Slugs hold no dot, so no page folder clashes with it. */
export const STYLESHEET_PATH = "site.css";

/** The stylesheet's address from the page with `slug`: `site.css`, `../../site.css`. */
const stylesheetHref = (slug: string): string =>
  "../".repeat(slug === "" ? 0 : slug.split("/").length) + STYLESHEET_PATH;

/**
 * The slugs to write. A one-page site (`meta.layout` `single`) holds the
 * spec's pages as groups of `index.html`, so their own slugs are not written;
 * the blog's pages (later list pages, categories, posts) are not groups and
 * are written, because the list links to them.
 */
function slugsToWrite(spec: ReturnType<typeof parseSiteSpec>): string[] {
  const all = siteSlugs(spec);
  if (spec.meta.layout !== "single") return all;
  const groups = new Set(pageSlugs(spec).filter((slug) => slug !== ""));
  return all.filter((slug) => !groups.has(slug));
}

/**
 * The files of the static site: `site.css`, then each page in `siteSlugs`
 * order. Links are relative and no Google font is linked, so the folder runs
 * on any static host with no request to our servers. Every media address is
 * the path of its copy in `media/` (`exportMedia` lists those files; their
 * bytes are `fetchExportMedia`'s). Throws a `ZodError` for an invalid spec.
 */
export function buildStaticSite(
  input: unknown,
  options: StaticSiteOptions,
): ExportFile[] {
  const spec = parseSiteSpec(input);
  // Each media address points at the copy in the package's media folder (P9.2).
  const mediaPaths = mediaPathsOf(exportMedia(spec));
  const pages = slugsToWrite(spec).map((slug) => ({
    path: pageFilePath(slug),
    contents: renderPageHtml(spec, slug, {
      sectionCss: options.sectionCss,
      links: "relative",
      fonts: "none",
      stylesheetHref: stylesheetHref(slug),
      mediaPaths,
    }),
  }));
  return [
    {
      path: STYLESHEET_PATH,
      contents: siteCss(spec.design.tokens, options.sectionCss),
    },
    ...pages,
  ];
}
