import { describe, expect, it } from "vitest";
import {
  blogPage,
  bodyMediaIds,
  categoryLists,
  categoryPageSlug,
  categorySlugs,
  listPageCount,
  listPageSlug,
  postPageSlug,
  publishedPosts,
  siteSpecSchema,
  type SiteSpec,
} from "@/spec";
import { at, brokenSpec, type Json } from "./helpers";

/**
 * P8.4a: the blog in the spec. A post has frontmatter fields (title, date,
 * author, slug, tags, an optional category and cover), a Markdown body and a
 * status. The `blogPost` section is the list of posts; the first page holding
 * a visible one is the blog's page, and each published post has a page under
 * it.
 */

function issuePaths(input: unknown): string[] {
  const result = siteSpecSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((issue) => issue.path.join("."));
}

const post = (over: Json = {}): Json => ({
  id: "post_1",
  slug: "hello",
  title: "Hello",
  date: "2026-11-20",
  author: "Ana",
  tags: [],
  excerpt: "",
  body: "",
  status: "published",
  ...over,
});

const listSection = (over: Json = {}): Json => ({
  id: "sec_blog",
  type: "blogPost",
  variant: "default",
  content: {},
  media: [],
  visible: true,
  ...over,
});

/** valid-small with a `news` page that holds the post list, and `posts`. */
const withBlog = (posts: Json[], edit: (s: Json) => void = () => {}) =>
  brokenSpec((s) => {
    (s.pages as Json[]).push({
      id: "page_news",
      slug: "news",
      title: "News",
      sections: [listSection()],
    });
    at(s, "blog").posts = posts;
    edit(s);
  });

const parse = (input: Json): SiteSpec => siteSpecSchema.parse(input);

describe("a post's frontmatter", () => {
  it("accepts a category from the blog's categories", () => {
    const spec = withBlog([post({ category: "news" })], (s) => {
      at(s, "blog", "settings").categories = ["news", "menu"];
    });
    expect(issuePaths(spec)).toEqual([]);
  });

  it("refuses a category that is not one of the blog's categories", () => {
    const spec = withBlog([post({ category: "gossip" })], (s) => {
      at(s, "blog", "settings").categories = ["news"];
    });
    expect(issuePaths(spec)).toContain("blog.posts.0.category");
  });

  it("refuses an empty category (no category is the missing key)", () => {
    const spec = withBlog([post({ category: "" })]);
    expect(issuePaths(spec)).toContain("blog.posts.0.category");
  });

  it("still accepts a post with no category (stored before P8.4)", () => {
    expect(issuePaths(withBlog([post()]))).toEqual([]);
  });

  it("refuses an empty tag", () => {
    const spec = withBlog([post({ tags: ["bread", ""] })]);
    expect(issuePaths(spec)).toContain("blog.posts.0.tags.1");
  });

  it.each([
    ["a draft", "draft"],
    ["a published post", "published"],
  ])("accepts %s", (_name, status) => {
    expect(issuePaths(withBlog([post({ status })]))).toEqual([]);
  });
});

describe("the blogPost section (the post list)", () => {
  it("still accepts the empty content stored before P8.4", () => {
    expect(issuePaths(withBlog([]))).toEqual([]);
  });

  it("accepts a heading and an introduction", () => {
    const spec = withBlog([], (s) => {
      at(s, "pages", 1, "sections", 0).content = {
        heading: "Latest news",
        intro: "What we have been up to.",
      };
    });
    expect(issuePaths(spec)).toEqual([]);
  });

  it.each([
    ["an empty heading", { heading: "" }, "heading"],
    ["an empty introduction", { intro: "" }, "intro"],
    ["an unknown key", { postId: "post_1" }, ""],
  ])("refuses %s", (_name, content, key) => {
    const spec = withBlog([], (s) => {
      at(s, "pages", 1, "sections", 0).content = content;
    });
    const path = ["pages.1.sections.0.content", key].filter(Boolean).join(".");
    expect(issuePaths(spec)).toContain(path);
  });
});

describe("blogPage", () => {
  it("is the first page holding a visible post list", () => {
    const spec = parse(
      withBlog([], (s) => {
        (s.pages as Json[]).push({
          id: "page_more",
          slug: "more",
          title: "More",
          sections: [listSection({ id: "sec_blog_2" })],
        });
      }),
    );
    expect(blogPage(spec)?.id).toBe("page_news");
  });

  it("skips a page whose post list is hidden", () => {
    const spec = parse(
      withBlog([], (s) => {
        at(s, "pages", 1, "sections", 0).visible = false;
      }),
    );
    expect(blogPage(spec)).toBeUndefined();
  });

  it("is undefined for a site with no post list", () => {
    expect(blogPage(parse(brokenSpec(() => {})))).toBeUndefined();
  });
});

describe("publishedPosts", () => {
  it("leaves drafts out and puts the newest first", () => {
    const spec = parse(
      withBlog([
        post({ id: "a", slug: "a", date: "2026-01-05" }),
        post({ id: "b", slug: "b", date: "2026-03-01", status: "draft" }),
        post({ id: "c", slug: "c", date: "2026-02-10" }),
      ]),
    );
    expect(publishedPosts(spec.blog).map((p) => p.id)).toEqual(["c", "a"]);
  });

  it("orders posts of the same day by title, then id, so the order is stable", () => {
    const spec = parse(
      withBlog([
        post({ id: "z", slug: "z", title: "Bread" }),
        post({ id: "y", slug: "y", title: "Apples" }),
        post({ id: "x", slug: "x", title: "Bread" }),
      ]),
    );
    expect(publishedPosts(spec.blog).map((p) => p.id)).toEqual(["y", "x", "z"]);
  });
});

describe("postPageSlug", () => {
  it("puts the post under the blog's page", () => {
    expect(postPageSlug("news", "hello")).toBe("news/hello");
    expect(postPageSlug("visit/news", "hello")).toBe("visit/news/hello");
  });

  it("puts the post at the top when the blog is the home page", () => {
    expect(postPageSlug("", "hello")).toBe("hello");
  });
});

describe("a post's page must not take a page's address", () => {
  it("refuses a published post whose page is a page of the spec", () => {
    const spec = withBlog([post({ slug: "team" })], (s) => {
      (s.pages as Json[]).push({
        id: "page_team",
        slug: "news/team",
        title: "Team",
        sections: [],
      });
    });
    expect(issuePaths(spec)).toContain("blog.posts.0.slug");
  });

  it("does not mind a draft there (a draft has no page)", () => {
    const spec = withBlog([post({ slug: "team", status: "draft" })], (s) => {
      (s.pages as Json[]).push({
        id: "page_team",
        slug: "news/team",
        title: "Team",
        sections: [],
      });
    });
    expect(issuePaths(spec)).toEqual([]);
  });

  it("does not mind when the site shows no post list (no post has a page)", () => {
    const spec = withBlog([post({ slug: "team" })], (s) => {
      at(s, "pages", 1, "sections", 0).visible = false;
      (s.pages as Json[]).push({
        id: "page_team",
        slug: "news/team",
        title: "Team",
        sections: [],
      });
    });
    expect(issuePaths(spec)).toEqual([]);
  });
});

describe("the list's pages (P8.4b)", () => {
  it("counts the list's pages from the published posts and postsPerPage, at least one", () => {
    expect(listPageCount(0, 10)).toBe(1);
    expect(listPageCount(10, 10)).toBe(1);
    expect(listPageCount(11, 10)).toBe(2);
    expect(listPageCount(3, 1)).toBe(3);
  });

  it("puts page 1 at the blog's page and the others under it", () => {
    expect(listPageSlug("news", 1)).toBe("news");
    expect(listPageSlug("news", 2)).toBe("news/page/2");
    expect(listPageSlug("", 1)).toBe("");
    expect(listPageSlug("", 3)).toBe("page/3");
  });

  const twoPages = (pageSlug: string, edit: (s: Json) => void = () => {}) =>
    withBlog(
      [post({ id: "a", slug: "a" }), post({ id: "b", slug: "b" })],
      (s) => {
        at(s, "blog", "settings").postsPerPage = 1;
        (s.pages as Json[]).push({
          id: "page_clash",
          slug: pageSlug,
          title: "Clash",
          sections: [],
        });
        edit(s);
      },
    );

  it("refuses a page at the address of one of the list's later pages", () => {
    expect(issuePaths(twoPages("news/page/2"))).toContain("pages.2.slug");
  });

  it("accepts that address when the list has only one page", () => {
    const spec = twoPages("news/page/2", (s) => {
      at(s, "blog", "settings").postsPerPage = 10;
    });
    expect(issuePaths(spec)).toEqual([]);
  });

  it("refuses a postsPerPage out of range at that field, and never throws (found in P8.5a)", () => {
    // 0 made the list-page check count to Infinity (RangeError, or a hang).
    for (const bad of [0, -1, 2.5, 101]) {
      const spec = twoPages("news/page/2", (s) => {
        at(s, "blog", "settings").postsPerPage = bad;
      });
      expect(() => issuePaths(spec), String(bad)).not.toThrow();
      expect(issuePaths(spec), String(bad)).toEqual([
        "blog.settings.postsPerPage",
      ]);
    }
  });

  it("does not count drafts: they make no list page", () => {
    const spec = twoPages("news/page/2", (s) => {
      at(s, "blog", "posts", 1).status = "draft";
    });
    expect(issuePaths(spec)).toEqual([]);
  });
});

describe("pictures in a post's body (P8.5b)", () => {
  it("lists the library ids a body names as media:<id>, in order, each once", () => {
    expect(
      bodyMediaIds(
        [
          "Text ![a](media:img_one) and ![b](media:img_two).",
          "![](media:img_one)",
          "![x](https://elsewhere.example.com/p.jpg) [a link](media:img_link)",
        ].join("\n\n"),
      ),
    ).toEqual(["img_one", "img_two"]);
    expect(bodyMediaIds("No pictures.")).toEqual([]);
  });
});

/**
 * P8.8: a page per category with published posts, at
 * `<blog page>/category/<category slug>`, paged like the main list.
 */
describe("category slugs (P8.8)", () => {
  it("makes a slug of each category name: lowercase words joined by hyphens, accents dropped", () => {
    expect(
      categorySlugs(["News", "Café & Bar", "  Summer   2026 ", "menu"]),
    ).toEqual(
      new Map([
        ["News", "news"],
        ["Café & Bar", "cafe-bar"],
        ["  Summer   2026 ", "summer-2026"],
        ["menu", "menu"],
      ]),
    );
  });

  it("gives two names with the same slug different slugs, in settings order", () => {
    expect(categorySlugs(["News", "news!", "News 2", "NEWS"])).toEqual(
      new Map([
        ["News", "news"],
        ["news!", "news-2"],
        // "news-2" is taken by then: the next free one.
        ["News 2", "news-2-2"],
        ["NEWS", "news-3"],
      ]),
    );
  });

  it("calls a name with no letter or number of a slug 'category'", () => {
    expect(categorySlugs(["!!!", "日本"])).toEqual(
      new Map([
        ["!!!", "category"],
        ["日本", "category-2"],
      ]),
    );
  });

  it("puts a category's pages under the blog's page, or at the top for a home-page blog", () => {
    expect(categoryPageSlug("news", "menu")).toBe("news/category/menu");
    expect(categoryPageSlug("news", "menu", 1)).toBe("news/category/menu");
    expect(categoryPageSlug("news", "menu", 2)).toBe(
      "news/category/menu/page/2",
    );
    expect(categoryPageSlug("", "menu")).toBe("category/menu");
    expect(categoryPageSlug("", "menu", 3)).toBe("category/menu/page/3");
  });
});

describe("categoryLists (P8.8)", () => {
  const blog = (posts: Json[], categories: string[]) =>
    ({ posts, settings: { postsPerPage: 10, categories } }) as never;

  it("lists each category with published posts, in settings order, its posts newest first", () => {
    const lists = categoryLists(
      blog(
        [
          post({ id: "a", date: "2026-01-01", category: "Menu" }),
          post({ id: "b", date: "2026-03-01", category: "Menu" }),
          post({ id: "c", category: "News" }),
          post({ id: "d" }),
        ],
        ["News", "Menu", "Empty"],
      ),
    );
    expect(
      lists.map((l) => [l.category, l.slug, l.posts.map((p) => p.id)]),
    ).toEqual([
      ["News", "news", ["c"]],
      ["Menu", "menu", ["b", "a"]],
    ]);
  });

  it("leaves drafts out: a category with only drafts has no list", () => {
    const lists = categoryLists(
      blog(
        [
          post({ id: "a", category: "Menu", status: "draft" }),
          post({ id: "b", category: "News", status: "draft" }),
          post({ id: "c", category: "News" }),
        ],
        ["Menu", "News"],
      ),
    );
    expect(lists.map((l) => [l.category, l.posts.map((p) => p.id)])).toEqual([
      ["News", ["c"]],
    ]);
  });
});

describe("a page must not take a category page's address (P8.8)", () => {
  const withCategory = (pageSlug: string, edit: (s: Json) => void = () => {}) =>
    withBlog(
      [
        post({ id: "a", slug: "a", category: "Menu" }),
        post({ id: "b", slug: "b", category: "Menu" }),
      ],
      (s) => {
        at(s, "blog", "settings").categories = ["Menu"];
        (s.pages as Json[]).push({
          id: "page_clash",
          slug: pageSlug,
          title: "Clash",
          sections: [],
        });
        edit(s);
      },
    );

  it("refuses a page at a category page's address", () => {
    expect(issuePaths(withCategory("news/category/menu"))).toEqual([
      "pages.2.slug",
    ]);
  });

  it("refuses a page at a later page of a category's list", () => {
    const spec = withCategory("news/category/menu/page/2", (s) => {
      at(s, "blog", "settings").postsPerPage = 1;
    });
    expect(issuePaths(spec)).toEqual(["pages.2.slug"]);
  });

  it("accepts that later address while the category's posts fit on one page", () => {
    expect(issuePaths(withCategory("news/category/menu/page/2"))).toEqual([]);
  });

  it("accepts a category's address when the category has no published post", () => {
    const spec = withCategory("news/category/menu", (s) => {
      at(s, "blog", "posts", 0).status = "draft";
      at(s, "blog", "posts", 1).status = "draft";
    });
    expect(issuePaths(spec)).toEqual([]);
  });

  it("accepts it when no page shows the post list (no category page then)", () => {
    const spec = withCategory("news/category/menu", (s) => {
      const news = (s.pages as Json[]).find((p) => p.id === "page_news")!;
      (news.sections as Json[])[0].visible = false;
    });
    expect(issuePaths(spec)).toEqual([]);
  });
});
