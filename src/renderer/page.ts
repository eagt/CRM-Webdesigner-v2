import { indexMedia, isImplemented, type SectionContext } from "@/sections";
import type { Page, Section, SiteSpec } from "@/spec";
import { pageHead, type HeadOptions, type PageHead } from "./head";
import {
  createHrefOf,
  pageFilePath,
  pageHref,
  type LinkOptions,
} from "./links";

export interface RenderOptions extends LinkOptions, HeadOptions {
  /**
   * Render sections with `visible: false` too (default `false`). The live site
   * and the export never show them; the editor preview sets this so the team
   * can still see and re-enable a hidden section.
   */
  includeHidden?: boolean;
}

/** Why a section of a page is not in `PagePlan.sections`. */
export type SkipReason = "hidden" | "unimplemented";

export interface SkippedSection {
  sectionId: string;
  type: Section["type"];
  reason: SkipReason;
}

export interface NavItem {
  label: string;
  href: string;
  /** The link points at the page being rendered. */
  current: boolean;
  /** An `external` target: opens the other site, so no `aria-current`. */
  external: boolean;
}

/**
 * One page, resolved from a spec: what to put in the `<head>`, which sections
 * to render and the context they get. A plain value (no HTML yet), so the
 * live site, the editor preview and the export build their output from the
 * same place.
 */
export interface PagePlan {
  page: Page;
  head: PageHead;
  /** Sections to render, in order, without the footers. Go inside `<main>`. */
  main: Section[];
  /** Footer sections, in order. Rendered after `<main>`, as the page's footer landmark. */
  footers: Section[];
  /** Sections left out, with the reason (for the editor to explain). */
  skipped: SkippedSection[];
  /** The header navigation (`navigation.header`) with addresses for this page. */
  navigation: NavItem[];
  /** The address of the home page from this page. */
  homeHref: string;
  /** Where the page is written in an export: `index.html`, `about/index.html`. */
  filePath: string;
  context: SectionContext;
}

/** The home page is the one with the empty slug; the schema requires a page for it only by convention. */
export function findPage(spec: SiteSpec, slug: string): Page | undefined {
  return spec.pages.find((page) => page.slug === slug);
}

/** Plan one page. `slug` is `""` for the home page. */
export function planPage(
  spec: SiteSpec,
  slug: string,
  options: RenderOptions = {},
): PagePlan {
  const page = findPage(spec, slug);
  if (!page) throw new RangeError(`The spec has no page with slug "${slug}"`);

  const main: Section[] = [];
  const footers: Section[] = [];
  const skipped: SkippedSection[] = [];
  for (const section of page.sections) {
    if (!section.visible && !options.includeHidden) {
      skipped.push({
        sectionId: section.id,
        type: section.type,
        reason: "hidden",
      });
    } else if (!isImplemented(section.type)) {
      skipped.push({
        sectionId: section.id,
        type: section.type,
        reason: "unimplemented",
      });
    } else {
      (section.type === "footer" ? footers : main).push(section);
    }
  }

  const hrefOf = createHrefOf(spec, page, options);
  const navigation = spec.navigation.header.map((link): NavItem => ({
    label: link.label,
    href: hrefOf(link.target),
    current: link.target.kind === "page" && link.target.pageId === page.id,
    external: link.target.kind === "external",
  }));

  return {
    page,
    head: pageHead(spec, page, options),
    main,
    footers,
    skipped,
    navigation,
    homeHref: pageHref(page.slug, "", options),
    filePath: pageFilePath(page.slug),
    context: {
      media: indexMedia(spec.mediaLibrary),
      forms: spec.forms,
      footerLinks: spec.navigation.footer,
      hrefOf,
    },
  };
}

/** The slugs of every page, in spec order (`""` is the home page). */
export function pageSlugs(spec: SiteSpec): string[] {
  return spec.pages.map((page) => page.slug);
}

/** Plan every page of the spec, in spec order. */
export function planSite(
  spec: SiteSpec,
  options: RenderOptions = {},
): PagePlan[] {
  return pageSlugs(spec).map((slug) => planPage(spec, slug, options));
}
