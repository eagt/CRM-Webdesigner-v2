import {
  siteSpecSchema,
  type Blog,
  type BlogPost,
  type MediaItem,
  type SiteSpec,
} from "@/spec";
import { UI } from "./strings";
import type { EditRefusal, EditResult } from "./transforms";

/**
 * The blog's posts and settings (P8.5a), as pure edits: spec in, new spec
 * out, every result the whole spec parsed with `siteSpecSchema`. A post is
 * site-wide content: the shell offers these only with site-wide rights, and
 * Remove Post only with `delete` (the server checks both, `keptItems` in
 * `src/crm/save-permission.ts`). A refused post edit says which field is
 * wrong, in words, so the panel can show it there; the schema decides, the
 * editor copies none of its rules.
 */

/** The fields of a post a person edits. */
export type PostField = Exclude<keyof BlogPost, "id">;

/**
 * A change to a post. `category` and `cover` are optional in the spec:
 * `null` takes them away.
 */
export type PostPatch = Partial<
  Omit<BlogPost, "id" | "category" | "cover"> & {
    category: string | null;
    cover: string | null;
  }
>;

export type PostResult =
  | { ok: true; spec: SiteSpec }
  | {
      ok: false;
      reason: EditRefusal;
      /** What is wrong, by field, in words (only for `invalid`). */
      problems: Partial<Record<PostField, string>>;
    };

const refuse = (reason: EditRefusal) => ({
  ok: false as const,
  reason,
  problems: {},
});

function withBlog(
  spec: SiteSpec,
  blog: Blog,
  addMedia?: MediaItem,
): { ok: true; spec: SiteSpec } | { ok: false; issues: Issue[] } {
  const parsed = siteSpecSchema.safeParse({
    ...spec,
    mediaLibrary: addMedia
      ? [...spec.mediaLibrary, addMedia]
      : spec.mediaLibrary,
    blog,
  });
  return parsed.success
    ? { ok: true, spec: parsed.data }
    : { ok: false, issues: parsed.error.issues };
}

type Issue = {
  path: PropertyKey[];
  code: string;
  message: string;
  origin?: string;
};

/** The schema's problems with post `index`, by field, in words for people. */
function problemsOf(
  issues: readonly Issue[],
  index: number,
): Partial<Record<PostField, string>> {
  const problems: Partial<Record<PostField, string>> = {};
  for (const issue of issues) {
    const [a, b, i, field] = issue.path;
    if (a !== "blog" || b !== "posts" || i !== index) continue;
    const key = (typeof field === "string" ? field : "title") as PostField;
    problems[key] ??= words(key, issue);
  }
  return problems;
}

function words(field: PostField, issue: Issue): string {
  if (issue.code === "too_small" || issue.code === "invalid_type")
    return UI.form.required;
  if (field === "date") return UI.blog.badDate;
  if (field === "slug" && issue.message.startsWith("Duplicate"))
    return UI.blog.slugTaken;
  if (field === "category") return UI.blog.unknownCategory;
  if (field === "cover") return UI.blog.badCover;
  // The schema's own rules (address pattern, a page's address) are written for people.
  return issue.message;
}

/** Every post, drafts too, newest first (then by title and id), for the panel's list. */
export function postsNewestFirst(blog: Pick<Blog, "posts">): BlogPost[] {
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...blog.posts].sort(
    (a, b) =>
      compare(b.date, a.date) ||
      compare(a.title, b.title) ||
      compare(a.id, b.id),
  );
}

/** Tags typed with commas between them: trimmed, no blanks, each once. */
export function parseTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(",")
        .map((tag) => tag.trim())
        .filter((tag) => tag !== ""),
    ),
  ];
}

export const joinTags = (tags: readonly string[]) => tags.join(", ");

const NEW_SLUG = "new-post";

/**
 * A new post at the end: a draft (never on the site until published) dated
 * `date` (passed in: the editor reads the clock, the edit does not), called
 * "New post" at the first free address `new-post`, `new-post-2`…, by the
 * newest post's author, or the site's name when there is none.
 */
export function addPost(
  spec: SiteSpec,
  { date }: { date: string },
): EditResult<{ postId: string }> {
  const posts = spec.blog.posts;
  const ids = new Set(posts.map((p) => p.id));
  const slugs = new Set(posts.map((p) => p.slug));
  let n = 1;
  while (ids.has(`post_${n}`)) n++;
  const id = `post_${n}`;
  let k = 1;
  const slugAt = (i: number) => (i === 1 ? NEW_SLUG : `${NEW_SLUG}-${i}`);
  while (slugs.has(slugAt(k))) k++;
  const post: BlogPost = {
    id,
    slug: slugAt(k),
    title: UI.blog.newTitle,
    date,
    author: postsNewestFirst(spec.blog)[0]?.author ?? spec.meta.name,
    tags: [],
    excerpt: "",
    body: "",
    status: "draft",
  };
  const out = withBlog(spec, { ...spec.blog, posts: [...posts, post] });
  return out.ok
    ? { ok: true, spec: out.spec, postId: id }
    : { ok: false, reason: "invalid" };
}

/**
 * Change fields of a post. `addMedia` is a new upload chosen as the cover:
 * it joins the library in the same edit.
 */
export function updatePost(
  spec: SiteSpec,
  postId: string,
  patch: PostPatch,
  addMedia?: MediaItem,
): PostResult {
  const index = spec.blog.posts.findIndex((p) => p.id === postId);
  if (index < 0) return refuse("unknown-post");
  const before = spec.blog.posts[index];
  const { category, cover, ...rest } = patch;
  const next: Record<string, unknown> = { ...before, ...rest };
  if (category === null) delete next.category;
  else if (category !== undefined) next.category = category;
  if (cover === null) delete next.cover;
  else if (cover !== undefined) next.cover = cover;
  if (!addMedia && JSON.stringify(next) === JSON.stringify(before))
    return refuse("unchanged");
  const posts = [...spec.blog.posts];
  posts[index] = next as BlogPost;
  const out = withBlog(spec, { ...spec.blog, posts }, addMedia);
  if (out.ok) return out;
  return {
    ok: false,
    reason: "invalid",
    problems: problemsOf(out.issues, index),
  };
}

/** Remove a post. Its cover stays in the library. A delete: the shell offers it only with `delete`. */
export function removePost(spec: SiteSpec, postId: string): EditResult {
  if (!spec.blog.posts.some((p) => p.id === postId))
    return { ok: false, reason: "unknown-post" };
  const out = withBlog(spec, {
    ...spec.blog,
    posts: spec.blog.posts.filter((p) => p.id !== postId),
  });
  return out.ok ? out : { ok: false, reason: "invalid" };
}

function withSettings(
  spec: SiteSpec,
  settings: Partial<Blog["settings"]>,
): EditResult {
  const out = withBlog(spec, {
    ...spec.blog,
    settings: { ...spec.blog.settings, ...settings },
  });
  return out.ok ? out : { ok: false, reason: "invalid" };
}

/** Add a category at the end (trimmed). Refused when blank, `unchanged` when the blog has it. */
export function addCategory(spec: SiteSpec, name: string): EditResult {
  const text = name.trim();
  if (text === "") return { ok: false, reason: "invalid" };
  const categories = spec.blog.settings.categories;
  if (categories.includes(text)) return { ok: false, reason: "unchanged" };
  return withSettings(spec, { categories: [...categories, text] });
}

/**
 * Remove a category. Refused (`in-use`) while a post is filed under it:
 * the posts are changed first, so removing a word never changes a post.
 */
export function removeCategory(spec: SiteSpec, name: string): EditResult {
  const categories = spec.blog.settings.categories;
  if (!categories.includes(name)) return { ok: false, reason: "unchanged" };
  if (spec.blog.posts.some((p) => p.category === name))
    return { ok: false, reason: "in-use" };
  return withSettings(spec, {
    categories: categories.filter((c) => c !== name),
  });
}

/** How many posts each page of the list shows (the schema allows 1 to 100). */
export function setPostsPerPage(spec: SiteSpec, n: number): EditResult {
  if (n === spec.blog.settings.postsPerPage)
    return { ok: false, reason: "unchanged" };
  return withSettings(spec, { postsPerPage: n });
}
