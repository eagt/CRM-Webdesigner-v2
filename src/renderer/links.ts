import type { LinkTarget } from "@/sections";
import type { Page, SiteSpec } from "@/spec";

/**
 * How links between pages are written (P2.8).
 *
 * - `root`: absolute paths from the site root, under an optional `basePath`
 *   (`/`, `/about`, `/blog/post`). For the live site and the preview.
 * - `relative`: paths from the page that holds the link, one folder per slug
 *   segment, ending in `/` (`./`, `about/`, `../contact/`). For the static
 *   export, which has no server rules and may sit in any folder of any host.
 *   Each page is the `index.html` of its folder, so `about/` needs a host that
 *   serves a folder's `index.html` (every static host does; a file opened
 *   from disk shows only the folder listing).
 */
export type LinkStyle = "root" | "relative";

export interface LinkOptions {
  /** Default `root`. */
  links?: LinkStyle;
  /**
   * Where the site is mounted when `links` is `root`, e.g. `/dev/site/studio`.
   * No trailing slash; ignored for `relative`.
   */
  basePath?: string;
}

const segments = (slug: string): string[] =>
  slug === "" ? [] : slug.split("/");

/** The file a page is written to in an export: `index.html`, `about/index.html`. */
export function pageFilePath(slug: string): string {
  return slug === "" ? "index.html" : `${slug}/index.html`;
}

/** Normalise a `basePath`: `""` or `/x/y` (never a trailing slash). */
function cleanBase(basePath: string | undefined): string {
  if (!basePath) return "";
  const trimmed = basePath.replace(/\/+$/, "");
  if (trimmed === "") return "";
  if (!trimmed.startsWith("/") || /[\s?#]/.test(trimmed)) {
    throw new RangeError(
      `basePath must be "" or a path such as "/site" (got "${basePath}")`,
    );
  }
  return trimmed;
}

/**
 * The address of the page with slug `toSlug`, written for the page with slug
 * `fromSlug`. Pure: the same inputs always give the same string.
 */
export function pageHref(
  fromSlug: string,
  toSlug: string,
  options: LinkOptions = {},
): string {
  if ((options.links ?? "root") === "root") {
    const base = cleanBase(options.basePath);
    // The home page under a base path is the base itself: `/x`, not `/x/`.
    return toSlug === "" ? base || "/" : `${base}/${toSlug}`;
  }
  const up = "../".repeat(segments(fromSlug).length);
  const down = toSlug === "" ? "" : `${toSlug}/`;
  return up + down === "" ? "./" : up + down;
}

/**
 * The `hrefOf` of `SectionContext` for one page: a page target becomes the
 * page's address, an anchor becomes `#id` (a section on the same page), an
 * external target is its URL. A page id that is not in the spec throws, since
 * a validated spec cannot hold one.
 */
export function createHrefOf(
  spec: Pick<SiteSpec, "pages">,
  from: Pick<Page, "slug">,
  options: LinkOptions = {},
): (target: LinkTarget) => string {
  const slugById = new Map(spec.pages.map((page) => [page.id, page.slug]));
  return (target) => {
    switch (target.kind) {
      case "page": {
        const slug = slugById.get(target.pageId);
        if (slug === undefined) {
          throw new RangeError(
            `Link to a page that is not in the spec: ${target.pageId}`,
          );
        }
        return pageHref(from.slug, slug, options);
      }
      case "anchor":
        return `#${target.anchorId}`;
      case "external":
        return target.url;
    }
  };
}
