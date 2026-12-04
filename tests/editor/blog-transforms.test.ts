import { describe, expect, it } from "vitest";
import {
  addCategory,
  addPost,
  joinTags,
  parseTags,
  postsNewestFirst,
  removeCategory,
  removePost,
  setPostsPerPage,
  updatePost,
} from "@/editor/blog-transforms";
import type { MediaItem, SiteSpec } from "@/spec";
import { editedSpec, fixtureSpec } from "../renderer/helpers";

// P8.5a: the blog's posts and settings, edited in the editor. Every result is
// the whole spec checked by `siteSpecSchema`; a refused edit says which field
// is wrong, in words, so the form can show it there.

const restaurant = fixtureSpec("valid-restaurant");
const studio = fixtureSpec("valid-studio");
const post = (spec: SiteSpec, id: string) =>
  spec.blog.posts.find((p) => p.id === id)!;
const ok = <T extends { ok: boolean }>(result: T) => {
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
};

describe("a new post", () => {
  it("is a draft at the end, dated as asked, with a free address and the newest post's author", () => {
    const out = ok(addPost(restaurant, { date: "2026-12-04" }));
    const added = out.spec.blog.posts.at(-1)!;
    expect(out.postId).toBe(added.id);
    expect(added).toMatchObject({
      status: "draft",
      date: "2026-12-04",
      title: "New post",
      slug: "new-post",
      // The newest post (the Christmas draft) is Ciara's.
      author: "Ciara Walsh",
      tags: [],
      excerpt: "",
      body: "",
    });
    expect(added.category).toBeUndefined();
    expect(added.cover).toBeUndefined();
    expect(out.spec.blog.posts).toHaveLength(restaurant.blog.posts.length + 1);
  });

  it("takes the next free id and address, and the site's name when there is no post yet", () => {
    const first = ok(addPost(studio, { date: "2026-12-04" }));
    expect(first.spec.blog.posts[0].author).toBe(studio.meta.name);
    const second = ok(addPost(first.spec, { date: "2026-12-04" }));
    const [a, b] = second.spec.blog.posts;
    expect(a.id).not.toBe(b.id);
    expect([a.slug, b.slug]).toEqual(["new-post", "new-post-2"]);
  });

  it("is refused for a date that is not a date", () => {
    expect(addPost(studio, { date: "4 December" })).toMatchObject({
      ok: false,
    });
  });
});

describe("editing a post", () => {
  it("changes the fields asked and keeps the others", () => {
    const next = ok(
      updatePost(restaurant, "post_oven", {
        title: "Our wood-fired oven",
        excerpt: "Hotter and faster.",
        body: "## Wood\n\nOak only.",
        tags: ["kitchen"],
        date: "2026-03-15",
        author: "Ciara W.",
      }),
    ).spec;
    expect(post(next, "post_oven")).toMatchObject({
      title: "Our wood-fired oven",
      excerpt: "Hotter and faster.",
      body: "## Wood\n\nOak only.",
      tags: ["kitchen"],
      date: "2026-03-15",
      author: "Ciara W.",
      slug: "new-oven",
      status: "published",
    });
    expect(post(next, "post_summer")).toEqual(post(restaurant, "post_summer"));
  });

  it("refuses a blank title or author at that field", () => {
    expect(updatePost(restaurant, "post_oven", { title: "" })).toMatchObject({
      ok: false,
      problems: { title: "Required" },
    });
    expect(updatePost(restaurant, "post_oven", { author: "" })).toMatchObject({
      ok: false,
      problems: { author: "Required" },
    });
  });

  it("refuses an address with other characters, and one another post has", () => {
    expect(
      updatePost(restaurant, "post_oven", { slug: "New Oven" }),
    ).toMatchObject({
      ok: false,
      problems: { slug: "Use lowercase letters, numbers and hyphens" },
    });
    expect(
      updatePost(restaurant, "post_oven", { slug: "summer-menu" }),
    ).toMatchObject({
      ok: false,
      problems: { slug: "Another post has this address." },
    });
  });

  it("refuses a published post at a page's address, and says so at the address", () => {
    const spec = editedSpec("valid-restaurant", (raw) => {
      const pages = (raw as { pages: { slug: string; id: string }[] }).pages;
      const copy = structuredClone(pages[1]) as Record<string, unknown>;
      copy.id = "page_opening";
      copy.slug = "visit/find-us/opening";
      copy.sections = [];
      pages.push(copy as { slug: string; id: string });
    });
    // A draft has no page, so its address may be anything free among posts.
    ok(updatePost(spec, "post_draft", { slug: "opening" }));
    const refused = updatePost(spec, "post_oven", { slug: "opening" });
    expect(refused).toMatchObject({ ok: false, reason: "invalid" });
    expect(refused.ok ? "" : refused.problems.slug).toMatch(
      /\/visit\/find-us\/opening is a page's address already/,
    );
  });

  it("publishes a draft and takes it back to a draft", () => {
    const published = ok(
      updatePost(restaurant, "post_draft", { status: "published" }),
    ).spec;
    expect(post(published, "post_draft").status).toBe("published");
    const back = ok(
      updatePost(published, "post_draft", { status: "draft" }),
    ).spec;
    expect(post(back, "post_draft").status).toBe("draft");
  });

  it("sets a category of the blog, clears it with null, and refuses any other", () => {
    const set = ok(
      updatePost(restaurant, "post_oven", { category: "news" }),
    ).spec;
    expect(post(set, "post_oven").category).toBe("news");
    const cleared = ok(updatePost(set, "post_oven", { category: null })).spec;
    expect("category" in post(cleared, "post_oven")).toBe(false);
    expect(
      updatePost(restaurant, "post_oven", { category: "gossip" }),
    ).toMatchObject({ ok: false, problems: { category: expect.any(String) } });
  });

  it("sets a cover from the library or a new upload, and clears it with null", () => {
    const cleared = ok(
      updatePost(restaurant, "post_summer", { cover: null }),
    ).spec;
    expect("cover" in post(cleared, "post_summer")).toBe(false);
    const upload: MediaItem = {
      id: "img_new_cover",
      kind: "image",
      url: "https://images.example.com/cover.jpg",
      alt: "Fresh bread",
      width: 1200,
      height: 800,
    };
    const added = ok(
      updatePost(restaurant, "post_oven", { cover: "img_new_cover" }, upload),
    ).spec;
    expect(post(added, "post_oven").cover).toBe("img_new_cover");
    expect(added.mediaLibrary.at(-1)?.id).toBe("img_new_cover");
    // A video is not a cover; an unknown id is refused.
    expect(
      updatePost(restaurant, "post_oven", { cover: "vid_tour" }),
    ).toMatchObject({ ok: false });
    expect(
      updatePost(restaurant, "post_oven", { cover: "img_nowhere" }),
    ).toMatchObject({ ok: false });
  });

  it("refuses an unknown post, and an edit that changes nothing", () => {
    expect(updatePost(restaurant, "post_none", { title: "X" })).toMatchObject({
      ok: false,
      reason: "unknown-post",
    });
    expect(
      updatePost(restaurant, "post_oven", {
        title: post(restaurant, "post_oven").title,
      }),
    ).toMatchObject({ ok: false, reason: "unchanged" });
  });
});

describe("removing a post", () => {
  it("takes it out of the blog, leaving its cover in the library", () => {
    const next = ok(removePost(restaurant, "post_summer")).spec;
    expect(next.blog.posts.map((p) => p.id)).toEqual([
      "post_oven",
      "post_draft",
    ]);
    expect(next.mediaLibrary.some((m) => m.id === "img_blog_cover")).toBe(true);
    expect(removePost(restaurant, "post_none")).toMatchObject({
      ok: false,
      reason: "unknown-post",
    });
  });
});

describe("tags", () => {
  it("reads tags separated by commas: trimmed, no blanks, no repeats", () => {
    expect(parseTags(" menu, seasonal,, menu ,  ")).toEqual([
      "menu",
      "seasonal",
    ]);
    expect(parseTags("")).toEqual([]);
    expect(joinTags(["menu", "seasonal"])).toBe("menu, seasonal");
  });
});

describe("the list in the panel", () => {
  it("shows every post, drafts too, newest first", () => {
    expect(postsNewestFirst(restaurant.blog).map((p) => p.id)).toEqual([
      "post_draft",
      "post_summer",
      "post_oven",
    ]);
  });
});

describe("the blog's settings", () => {
  it("adds a category (trimmed), refusing a blank or one it has", () => {
    const next = ok(addCategory(restaurant, "  events ")).spec;
    expect(next.blog.settings.categories).toEqual([
      "menu",
      "news",
      "seasonal",
      "events",
    ]);
    expect(addCategory(restaurant, "  ")).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(addCategory(restaurant, "news")).toMatchObject({
      ok: false,
      reason: "unchanged",
    });
  });

  it("removes a category no post uses, and refuses one a post uses", () => {
    const next = ok(removeCategory(restaurant, "seasonal")).spec;
    expect(next.blog.settings.categories).toEqual(["menu", "news"]);
    const used = ok(
      updatePost(restaurant, "post_oven", { category: "news" }),
    ).spec;
    expect(removeCategory(used, "news")).toMatchObject({
      ok: false,
      reason: "in-use",
    });
  });

  it("sets the posts per page from 1 to 100", () => {
    expect(ok(setPostsPerPage(restaurant, 3)).spec.blog.settings).toMatchObject(
      { postsPerPage: 3 },
    );
    for (const bad of [0, 101, 2.5, Number.NaN]) {
      expect(setPostsPerPage(restaurant, bad), String(bad)).toMatchObject({
        ok: false,
      });
    }
  });
});
