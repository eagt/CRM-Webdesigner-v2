import type { Blog, BlogPost, Page } from "./schema";

/**
 * The blog (P8.4a): which page shows it, which posts are on the site and where
 * their pages are. Pure, so the schema, the renderer and the editor agree.
 */

/**
 * The blog's page: the first page, in spec order, holding a visible post list
 * (a `blogPost` section). Its address is the list's, and each published post
 * has a page under it. `undefined` when no page shows the list: then the site
 * has no post pages.
 */
export function blogPage<P extends Pick<Page, "slug" | "sections">>(spec: {
  pages: readonly P[];
}): P | undefined {
  return spec.pages.find((page) =>
    page.sections.some(
      (section) => section.type === "blogPost" && section.visible,
    ),
  );
}

/**
 * The posts the site shows: published ones only (a draft never renders),
 * newest first; posts of the same day by title, then id, so the order never
 * depends on the order they were stored in.
 */
export function publishedPosts(blog: Pick<Blog, "posts">): BlogPost[] {
  return blog.posts
    .filter((post) => post.status === "published")
    .sort(
      (a, b) =>
        compare(b.date, a.date) ||
        compare(a.title, b.title) ||
        compare(a.id, b.id),
    );
}

/** By code unit, not `localeCompare`: the order must not depend on the machine's locale. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The slug of a post's page: under the blog's page (`news/hello`), or at the top when the blog is the home page. */
export function postPageSlug(blogSlug: string, postSlug: string): string {
  return blogSlug === "" ? postSlug : `${blogSlug}/${postSlug}`;
}

/**
 * How many pages the post list has (P8.4b): `postsPerPage` published posts
 * each, and always at least one (the blog's page, even with no posts).
 */
export function listPageCount(published: number, postsPerPage: number): number {
  return Math.max(1, Math.ceil(published / postsPerPage));
}

/**
 * The slug of the list's page `n` (from 1): page 1 is the blog's page itself,
 * the others are under it (`news/page/2`, or `page/2` when the blog is the
 * home page).
 */
export function listPageSlug(blogSlug: string, n: number): string {
  if (n <= 1) return blogSlug;
  return blogSlug === "" ? `page/${n}` : `${blogSlug}/page/${n}`;
}

/**
 * How a post's body takes a picture (P8.5b): Markdown image syntax whose
 * address is `media:<id>` of an image of the media library, e.g.
 * `![](media:img_pizza)`. Only library media, so the export carries every
 * picture; the alt text is the library's. Any other picture is not drawn.
 */
export const BODY_MEDIA_SCHEME = "media:";

/** The library ids a body's pictures name, in order, each once (for the export). */
export function bodyMediaIds(body: string): string[] {
  const ids = [...body.matchAll(/!\[[^\]]*\]\(media:([^)\s]+)\)/g)].map(
    (match) => match[1],
  );
  return [...new Set(ids)];
}
