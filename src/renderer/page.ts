import { indexMedia, isImplemented, type SectionContext } from "@/sections";
import {
  blogPage,
  postPageSlug,
  publishedPosts,
  type BlogPost,
  type DesignTokens,
  type Page,
  type Section,
  type SiteSpec,
} from "@/spec";
import { pageHead, type HeadOptions, type PageHead } from "./head";
import {
  createHrefOf,
  pageFilePath,
  pageHref,
  type LinkOptions,
} from "./links";

export interface RenderOptions extends LinkOptions, HeadOptions {
  /**
   * Overrides `meta.layout`. The editor preview sets `pages`: it works on one
   * page of the spec at a time, whatever the published site looks like.
   */
  layout?: "single" | "pages";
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

/** One page of the spec as a group of a one-page site. */
export interface PageGroup {
  /** The element's id, and the menu link's target: `home`, `about`, `blog-news`. */
  id: string;
  pageId: string;
  /** Sections to render, in order, without the footers. */
  sections: Section[];
}

/** The id of a page's group: `home` for the home page, the slug with `-` for `/`. */
export const groupId = (slug: string) =>
  slug === "" ? "home" : slug.replace(/\//g, "-");

/**
 * One page, resolved from a spec: what to put in the `<head>`, which sections
 * to render and the context they get. A plain value (no HTML yet), so the
 * live site, the editor preview and the export build their output from the
 * same place.
 */
export interface PagePlan {
  /**
   * The page. For a post's page (P8.4a) it is made from the post: its slug,
   * the post's title and excerpt as the title and description, its cover as
   * the social image, and the blog page's footers as its sections.
   */
  page: Page;
  /**
   * A post's page (P8.4a): the post, drawn by `BlogPostView` in `<main>`.
   * `null` for a page of the spec.
   */
  post: BlogPost | null;
  head: PageHead;
  /** Sections to render, in order, without the footers. Go inside `<main>`. */
  main: Section[];
  /**
   * A one-page site (`meta.layout` is `single`): the groups, one for each page
   * of the spec, which together are `main`. `null` otherwise.
   */
  groups: PageGroup[] | null;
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
  /**
   * The site's colours, for a section's and a word's own colours in both
   * themes (P3.20a). `dark` is `design.tokens.darkColors`, `null` when the
   * site has no dark theme.
   */
  palette: SitePalette;
}

export interface SitePalette {
  light: DesignTokens["colors"];
  dark: DesignTokens["colors"] | null;
}

/** The home page is the one with the empty slug; the schema requires a page for it only by convention. */
export function findPage(spec: SiteSpec, slug: string): Page | undefined {
  return spec.pages.find((page) => page.slug === slug);
}

/**
 * The pages of the published posts (P8.4a): under the blog's page, in the
 * order of `publishedPosts`. None when no page shows the post list. A draft
 * never has one.
 */
export function postPages(
  spec: SiteSpec,
): { slug: string; post: BlogPost; blog: Page }[] {
  const blog = blogPage(spec);
  if (!blog) return [];
  return publishedPosts(spec.blog).map((post) => ({
    slug: postPageSlug(blog.slug, post.slug),
    post,
    blog,
  }));
}

/**
 * Every address of the site, in order: the pages of the spec, then the posts'
 * pages (P8.4a). What the live site and the export write, one file each.
 */
export function siteSlugs(spec: SiteSpec): string[] {
  return [...pageSlugs(spec), ...postPages(spec).map((route) => route.slug)];
}

/** A post's page as a page: see `PagePlan.page`. */
function postAsPage(
  post: BlogPost,
  slug: string,
  blog: Page,
  options: RenderOptions,
): Page {
  return {
    id: `${blog.id}__${post.id}`,
    slug,
    title: post.title,
    seo: {
      ...(post.excerpt ? { description: post.excerpt } : {}),
      ...(post.cover ? { ogImage: post.cover } : {}),
    },
    sections: blog.sections.filter(
      (section) =>
        section.type === "footer" &&
        (section.visible || options.includeHidden === true),
    ),
  };
}

/**
 * Plan one page. `slug` is `""` for the home page, or a post's page
 * (`siteSlugs`). Throws a `RangeError` for any other slug, a draft's too.
 */
export function planPage(
  spec: SiteSpec,
  slug: string,
  options: RenderOptions = {},
): PagePlan {
  let page = findPage(spec, slug);
  let post: BlogPost | null = null;
  if (!page) {
    const route = postPages(spec).find((r) => r.slug === slug);
    if (!route)
      throw new RangeError(`The spec has no page with slug "${slug}"`);
    post = route.post;
    page = postAsPage(route.post, slug, route.blog, options);
  }

  const single =
    (options.layout ?? spec.meta.layout) === "single" && slug === "";
  const skipped: SkippedSection[] = [];
  const sort = (from: Page, main: Section[], footers: Section[]) => {
    for (const section of from.sections) {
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
  };

  let main: Section[] = [];
  let footers: Section[] = [];
  let groups: PageGroup[] | null = null;
  if (single) {
    // Every page is a group; the footer is the site's, taken from the first
    // page that has one, so it appears once and last.
    groups = [];
    for (const from of spec.pages) {
      const own: Section[] = [];
      const foot: Section[] = [];
      sort(from, own, foot);
      if (footers.length === 0) footers = foot;
      groups.push({ id: groupId(from.slug), pageId: from.id, sections: own });
    }
    main = groups.flatMap((group) => group.sections);
  } else {
    sort(page, main, footers);
  }

  const groupOf = new Map(spec.pages.map((p) => [p.id, groupId(p.slug)]));
  const pageHrefOf = createHrefOf(spec, page, options);
  // A one-page site is one file: a link to a page goes to its group (P3.20c),
  // like the menu. Following it changes the address, and the one-page script
  // then shows that group (`popstate`).
  const hrefOf: typeof pageHrefOf = (target) =>
    groups && target.kind === "page" && groupOf.has(target.pageId)
      ? `#${groupOf.get(target.pageId)}`
      : pageHrefOf(target);
  const navigation = spec.navigation.header.map((link): NavItem => ({
    label: link.label,
    href:
      groups && link.target.kind === "page"
        ? `#${groupOf.get(link.target.pageId) ?? ""}`
        : hrefOf(link.target),
    current:
      !groups && link.target.kind === "page" && link.target.pageId === page.id,
    external: link.target.kind === "external",
  }));

  const blog = blogPage(spec);
  const from = page.slug;
  return {
    page,
    post,
    head: pageHead(spec, page, options),
    main,
    groups,
    footers,
    skipped,
    navigation,
    homeHref: pageHref(page.slug, "", options),
    filePath: pageFilePath(page.slug),
    palette: {
      light: spec.design.tokens.colors,
      dark: spec.design.tokens.darkColors ?? null,
    },
    context: {
      media: indexMedia(spec.mediaLibrary),
      forms: spec.forms,
      footerLinks: spec.navigation.footer,
      galleries: spec.galleries,
      hrefOf,
      blog: {
        posts: blog
          ? publishedPosts(spec.blog).map((p) => ({
              post: p,
              href: pageHref(from, postPageSlug(blog.slug, p.slug), options),
            }))
          : [],
        href: blog ? pageHref(from, blog.slug, options) : null,
        language: spec.meta.language,
      },
    },
  };
}

/** The slugs of every page of the spec, in spec order (`""` is the home page). Posts' pages: `siteSlugs`. */
export function pageSlugs(spec: SiteSpec): string[] {
  return spec.pages.map((page) => page.slug);
}

/** Plan every page of the site, in `siteSlugs` order (posts' pages last). */
export function planSite(
  spec: SiteSpec,
  options: RenderOptions = {},
): PagePlan[] {
  return siteSlugs(spec).map((slug) => planPage(spec, slug, options));
}
