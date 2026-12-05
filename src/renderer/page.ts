import { indexMedia, isImplemented, type SectionContext } from "@/sections";
import {
  blogPage,
  categoryLists,
  categoryPageSlug,
  listPageCount,
  listPageSlug,
  postPageSlug,
  publishedPosts,
  type BlogPost,
  type DesignTokens,
  type Page,
  type Section,
  type SiteSpec,
} from "@/spec";
import { pageHead, type HeadOptions, type PageHead } from "./head";
import { relocateMedia, type MediaPaths } from "./media-paths";
import { pageText } from "./strings";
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
  /**
   * Where the export copied each media file (P9.2): library address to the
   * file's path from the site's root. Each mapped address is then written from
   * the page (relative to its folder for `relative` links), and the social
   * image gets `meta.domain` in front when the site has one. Unmapped
   * addresses are written as stored. The live site and the preview leave it out.
   */
  mediaPaths?: MediaPaths;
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
   * (A later page of the post list, P8.4b, is the blog's page again: `post`
   * is `null` and `context.blog` holds that page's posts.)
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
 * The later pages of the post list (P8.4b): page 2 onwards, each holding the
 * next `postsPerPage` published posts. None while they fit on one page (the
 * blog's own page is page 1), and none when no page shows the list.
 */
export function listPages(
  spec: SiteSpec,
): { slug: string; number: number; blog: Page }[] {
  const blog = blogPage(spec);
  if (!blog) return [];
  const count = listPageCount(
    publishedPosts(spec.blog).length,
    spec.blog.settings.postsPerPage,
  );
  return Array.from({ length: count - 1 }, (_, i) => ({
    slug: listPageSlug(blog.slug, i + 2),
    number: i + 2,
    blog,
  }));
}

/**
 * The pages of the categories (P8.8): for each category with a published
 * post (`categoryLists`, settings order), its list at
 * `<blog page>/category/<slug>` and its later pages, `postsPerPage` posts
 * each. None when no page shows the post list. Drafts take no place.
 */
export function categoryPages(spec: SiteSpec): {
  slug: string;
  number: number;
  category: string;
  categorySlug: string;
  posts: BlogPost[];
  blog: Page;
}[] {
  const blog = blogPage(spec);
  if (!blog) return [];
  const perPage = spec.blog.settings.postsPerPage;
  return categoryLists(spec.blog).flatMap((list) =>
    Array.from(
      { length: listPageCount(list.posts.length, perPage) },
      (_, i) => ({
        slug: categoryPageSlug(blog.slug, list.slug, i + 1),
        number: i + 1,
        category: list.category,
        categorySlug: list.slug,
        posts: list.posts,
        blog,
      }),
    ),
  );
}

/**
 * Every address of the site, in order: the pages of the spec, the post
 * list's later pages (P8.4b), the categories' pages (P8.8), then the posts'
 * pages (P8.4a). What the live site and the export write, one file each.
 */
export function siteSlugs(spec: SiteSpec): string[] {
  return [
    ...pageSlugs(spec),
    ...listPages(spec).map((route) => route.slug),
    ...categoryPages(spec).map((route) => route.slug),
    ...postPages(spec).map((route) => route.slug),
  ];
}

/**
 * A later page of the post list as a page: the blog's page with its own
 * slug, an id of its own (so no header link is marked current) and "page n"
 * in its title.
 */
function listAsPage(blog: Page, slug: string, n: number): Page {
  const seoTitle = blog.seo?.title;
  return {
    ...blog,
    id: `${blog.id}__page_${n}`,
    slug,
    title: pageText.listPage(blog.title, n),
    ...(blog.seo
      ? {
          seo: {
            ...blog.seo,
            ...(seoTitle ? { title: pageText.listPage(seoTitle, n) } : {}),
          },
        }
      : {}),
  };
}

/**
 * A category's list page as a page (P8.8): the blog's page with its own slug
 * and id (no header link is marked current) and the category in its title
 * ("News: Recipes", then "News: Recipes, page 2").
 */
function categoryAsPage(
  blog: Page,
  route: {
    slug: string;
    number: number;
    category: string;
    categorySlug: string;
  },
): Page {
  const title = (base: string) => {
    const named = pageText.categoryPage(base, route.category);
    return route.number > 1 ? pageText.listPage(named, route.number) : named;
  };
  const seoTitle = blog.seo?.title;
  return {
    ...blog,
    id: `${blog.id}__category_${route.categorySlug}_${route.number}`,
    slug: route.slug,
    title: title(blog.title),
    ...(blog.seo
      ? {
          seo: {
            ...blog.seo,
            ...(seoTitle ? { title: title(seoTitle) } : {}),
          },
        }
      : {}),
  };
}

/** A post's page as a page: see `PagePlan.page`. */
function postAsPage(
  post: BlogPost,
  slug: string,
  blog: Page | undefined,
  options: RenderOptions,
): Page {
  return {
    id: `${blog?.id ?? "post"}__${post.id}`,
    slug,
    title: post.title,
    seo: {
      ...(post.excerpt ? { description: post.excerpt } : {}),
      ...(post.cover ? { ogImage: post.cover } : {}),
    },
    sections: (blog?.sections ?? []).filter(
      (section) =>
        section.type === "footer" &&
        (section.visible || options.includeHidden === true),
    ),
  };
}

/**
 * Plan one page. `slug` is `""` for the home page, a later page of the post
 * list or a post's page (`siteSlugs`). Throws a `RangeError` for any other
 * slug, a draft's too.
 */
export function planPage(
  spec: SiteSpec,
  slug: string,
  options: RenderOptions = {},
): PagePlan {
  let page = findPage(spec, slug);
  let post: BlogPost | null = null;
  /** The number of the post list's page this is, or `null` for any other page. */
  let listNumber: number | null = null;
  /** A category's list page (P8.8): the category and its posts. */
  let category: ListCategory | null = null;
  const blog = blogPage(spec);
  if (page && blog && page.id === blog.id) listNumber = 1;
  if (!page) {
    const list = listPages(spec).find((r) => r.slug === slug);
    const inCategory = categoryPages(spec).find((r) => r.slug === slug);
    const route = postPages(spec).find((r) => r.slug === slug);
    if (list) {
      listNumber = list.number;
      page = listAsPage(list.blog, slug, list.number);
    } else if (inCategory) {
      listNumber = inCategory.number;
      category = {
        name: inCategory.category,
        slug: inCategory.categorySlug,
        posts: inCategory.posts,
      };
      page = categoryAsPage(inCategory.blog, inCategory);
    } else if (route) {
      post = route.post;
      page = postAsPage(route.post, slug, route.blog, options);
    } else {
      throw new RangeError(`The spec has no page with slug "${slug}"`);
    }
  }
  return planResolved(spec, slug, page, post, listNumber, category, options);
}

/** The category a category page shows (P8.8). */
interface ListCategory {
  name: string;
  slug: string;
  /** Its published posts, newest first. */
  posts: BlogPost[];
}

/**
 * A post's own page for the editor's preview (P8.5b): any post, a draft
 * too, at the address it has (or will have once published) under the blog's
 * page, or at the top with no list to go back to while no page shows the
 * list. Only the editor asks for this: `siteSlugs`, `planPage` and
 * `planSite` (the live site and the export) never plan a draft.
 * Throws a `RangeError` for a post the spec does not have.
 */
export function planPostPreview(
  spec: SiteSpec,
  postId: string,
  options: RenderOptions = {},
): PagePlan {
  const post = spec.blog.posts.find((candidate) => candidate.id === postId);
  if (!post) throw new RangeError(`The spec has no post with id "${postId}"`);
  const blog = blogPage(spec);
  const slug = blog ? postPageSlug(blog.slug, post.slug) : post.slug;
  return planResolved(
    spec,
    slug,
    postAsPage(post, slug, blog, options),
    post,
    null,
    null,
    options,
  );
}

/** The plan of a page already found: a page of the spec, a list page or a post's page. */
function planResolved(
  spec: SiteSpec,
  slug: string,
  page: Page,
  post: BlogPost | null,
  listNumber: number | null,
  category: ListCategory | null,
  options: RenderOptions,
): PagePlan {
  if (options.mediaPaths)
    spec = relocateMedia(spec, page.slug, options.mediaPaths, options);
  const blog = blogPage(spec);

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
  const slugOf = new Map(spec.pages.map((p) => [p.id, p.slug]));
  const from = page.slug;
  // A one-page site is one file: a link to a page goes to its group (P3.20c),
  // like the menu. Following it changes the address, and the one-page script
  // then shows that group (`popstate`). The blog's own pages (posts, later
  // list pages, categories) are files of their own (P9.1), so from them a
  // page other than home is the home page's address plus the group.
  const oneFile = (options.layout ?? spec.meta.layout) === "single";
  const pagesAsGroups = new Set(pageSlugs(spec).filter((s) => s !== ""));
  const addressOf = (to: string): string =>
    oneFile && pagesAsGroups.has(to)
      ? `${groups ? "" : pageHref(from, "", options)}#${groupId(to)}`
      : pageHref(from, to, options);
  const pageHrefOf = createHrefOf(spec, page, options);
  const hrefOf: typeof pageHrefOf = (target) => {
    if (target.kind !== "page" || !slugOf.has(target.pageId))
      return pageHrefOf(target);
    if (groups) return `#${groupOf.get(target.pageId) ?? ""}`;
    return addressOf(slugOf.get(target.pageId) ?? "");
  };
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

  const perPage = spec.blog.settings.postsPerPage;
  const published = blog ? publishedPosts(spec.blog) : [];
  // A category page lists that category's posts and pages them under its own address.
  const listed = category ? category.posts : published;
  const listCount = listPageCount(listed.length, perPage);
  const listSlug = (n: number) =>
    blog && category
      ? categoryPageSlug(blog.slug, category.slug, n)
      : listPageSlug(blog?.slug ?? "", n);
  // A list page shows its own posts; any other page with a list, the first page.
  const shown = (listNumber ?? 1) - 1;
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
          ? listed.slice(shown * perPage, (shown + 1) * perPage).map((p) => ({
              post: p,
              href: pageHref(from, postPageSlug(blog.slug, p.slug), options),
            }))
          : [],
        href: blog ? addressOf(blog.slug) : null,
        language: spec.meta.language,
        // Only the list's own pages have the menu, and only when there are two or more.
        pagination:
          blog && listNumber !== null && listCount > 1
            ? {
                current: listNumber,
                pages: Array.from({ length: listCount }, (_, i) => ({
                  number: i + 1,
                  href: addressOf(listSlug(i + 1)),
                })),
              }
            : null,
        category: category?.name ?? null,
        // Each category with a page (P8.8), so a post's category links to it.
        categories: blog
          ? categoryLists(spec.blog).map((list) => ({
              name: list.category,
              href: pageHref(
                from,
                categoryPageSlug(blog.slug, list.slug),
                options,
              ),
            }))
          : [],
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
