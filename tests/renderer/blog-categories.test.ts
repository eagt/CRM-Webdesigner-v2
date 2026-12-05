import { describe, expect, it } from "vitest";
import {
  categoryPages,
  listPages,
  pageSlugs,
  planPage,
  planPostPreview,
  postPages,
  siteSlugs,
} from "@/renderer";
import { renderPageHtml, renderSiteHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { at, editedSpec } from "./helpers";

/**
 * P8.8: a page per category with published posts, at
 * `<blog page>/category/<category slug>`, the blog's page again with the list
 * showing only that category's posts, paged as the main list. The
 * restaurant's blog ("Find us") gets "menu" on both published posts and
 * "seasonal" on the draft only, so "seasonal" (and "news") have no page.
 */
const BLOG = "visit/find-us";
const MENU = `${BLOG}/category/menu`;
const MENU_2 = `${MENU}/page/2`;

const categorised = (postsPerPage = 6) =>
  editedSpec("valid-restaurant", (s) => {
    at(s, "blog", "settings").postsPerPage = postsPerPage;
    at(s, "blog", "posts", 0).category = "menu";
    at(s, "blog", "posts", 1).category = "menu";
    at(s, "blog", "posts", 2).category = "seasonal";
  });
const options = { sectionCss: readSectionCss() };

describe("the category pages among the site's addresses", () => {
  it("come after the list's pages and before the posts' pages", () => {
    const spec = categorised(1);
    expect(siteSlugs(spec)).toEqual([
      ...pageSlugs(spec),
      ...listPages(spec).map((r) => r.slug),
      MENU,
      MENU_2,
      ...postPages(spec).map((r) => r.slug),
    ]);
  });

  it("are only the categories with a published post (a draft makes no page)", () => {
    const slugs = categoryPages(categorised()).map((r) => r.slug);
    expect(slugs).toEqual([MENU]);
    expect(siteSlugs(categorised())).not.toContain(`${BLOG}/category/seasonal`);
    expect(siteSlugs(categorised())).not.toContain(`${BLOG}/category/news`);
  });

  it("are none when no page shows the post list", () => {
    const hidden = editedSpec("valid-restaurant", (s) => {
      at(s, "blog", "posts", 0).category = "menu";
      for (const page of s.pages as {
        sections: { type: string; visible: boolean }[];
      }[])
        for (const section of page.sections)
          if (section.type === "blogPost") section.visible = false;
    });
    expect(categoryPages(hidden)).toEqual([]);
  });
});

describe("a category page's plan", () => {
  const spec = categorised(1);
  const first = planPage(spec, MENU);
  const second = planPage(spec, MENU_2);

  it("shows that category's posts of its page, newest first", () => {
    expect(first.context.blog.posts.map((e) => e.post.id)).toEqual([
      "post_summer",
    ]);
    expect(second.context.blog.posts.map((e) => e.post.id)).toEqual([
      "post_oven",
    ]);
  });

  it("leaves out a post of another category", () => {
    const mixed = editedSpec("valid-restaurant", (s) => {
      at(s, "blog", "posts", 0).category = "menu";
      at(s, "blog", "posts", 1).category = "news";
    });
    expect(
      planPage(mixed, MENU).context.blog.posts.map((e) => e.post.id),
    ).toEqual(["post_summer"]);
  });

  it("is the blog's page again, says which category it shows, and is not a post", () => {
    const blog = planPage(spec, BLOG);
    expect(first.main.map((s) => s.id)).toEqual(blog.main.map((s) => s.id));
    expect(first.footers.map((s) => s.id)).toEqual(
      blog.footers.map((s) => s.id),
    );
    expect(first.post).toBeNull();
    expect(first.context.blog.category).toBe("menu");
    expect(blog.context.blog.category).toBeNull();
    expect(first.context.blog.href).toBe(`/${BLOG}`);
  });

  it("pages the category's posts with their own menu", () => {
    expect(first.context.blog.pagination).toEqual({
      current: 1,
      pages: [
        { number: 1, href: `/${MENU}` },
        { number: 2, href: `/${MENU_2}` },
      ],
    });
    expect(second.context.blog.pagination?.current).toBe(2);
    expect(planPage(categorised(), MENU).context.blog.pagination).toBeNull();
  });

  it("names the category in its title, and marks no header link as current", () => {
    const template = spec.meta.seo.titleTemplate;
    expect(first.head.title).toBe(template.replace("%s", "Find us: menu"));
    expect(second.head.title).toBe(
      template.replace("%s", "Find us: menu, page 2"),
    );
    expect(first.navigation.some((item) => item.current)).toBe(false);
    expect(first.page.id).not.toBe(planPage(spec, BLOG).page.id);
  });

  it("writes the addresses from where it is, for the export", () => {
    const relative = planPage(spec, MENU_2, { links: "relative" });
    expect(relative.filePath).toBe(`${MENU_2}/index.html`);
    expect(relative.context.blog.pagination?.pages.map((p) => p.href)).toEqual([
      `../../../../../../${MENU}/`,
      `../../../../../../${MENU_2}/`,
    ]);
  });

  it("refuses a category page that does not exist", () => {
    expect(() => planPage(spec, `${BLOG}/category/seasonal`)).toThrow(
      RangeError,
    );
    expect(() => planPage(spec, `${MENU}/page/3`)).toThrow(RangeError);
    expect(() => planPage(categorised(), MENU_2)).toThrow(RangeError);
  });
});

describe("the address of each category page, on every page", () => {
  it("is given for the categories with a page, from the page being drawn", () => {
    const spec = categorised();
    expect(planPage(spec, BLOG).context.blog.categories).toEqual([
      { name: "menu", href: `/${MENU}` },
    ]);
    const relative = planPage(spec, `${BLOG}/summer-menu`, {
      links: "relative",
    });
    expect(relative.context.blog.categories).toEqual([
      { name: "menu", href: `../../../${MENU}/` },
    ]);
  });

  it("is not given for a draft's category in the editor's preview (it has no page)", () => {
    const preview = planPostPreview(categorised(), "post_draft");
    expect(preview.context.blog.categories.map((c) => c.name)).not.toContain(
      "seasonal",
    );
  });
});

describe("the category pages as HTML", () => {
  it("shows the category's heading, its posts only and a link to every post", () => {
    const spec = editedSpec("valid-restaurant", (s) => {
      at(s, "blog", "posts", 0).category = "menu";
      at(s, "blog", "posts", 1).category = "news";
    });
    const html = renderPageHtml(spec, MENU, options);
    expect(html).toMatch(/<h2[^>]*>Posts in menu<\/h2>/);
    expect(html).toContain("The summer menu is here");
    expect(html).not.toContain("Our new oven");
    expect(html).toMatch(
      new RegExp(`<a[^>]*href="/${BLOG}"[^>]*>All posts</a>`),
    );
  });

  it("links a post's category to its page, in the list and on the post's page", () => {
    const spec = categorised();
    for (const slug of [BLOG, `${BLOG}/summer-menu`]) {
      const html = renderPageHtml(spec, slug, options);
      expect(html, slug).toMatch(
        new RegExp(`<a[^>]*href="/${MENU}"[^>]*>menu</a>`),
      );
    }
  });

  it("writes every category page as a file of the export, and none for a category with only drafts", () => {
    const files = renderSiteHtml(categorised(1), {
      ...options,
      links: "relative",
    }).map((page) => page.filePath);
    expect(files).toContain(`${MENU}/index.html`);
    expect(files).toContain(`${MENU_2}/index.html`);
    expect(files.some((f) => f.includes("category/seasonal"))).toBe(false);
  });
});
