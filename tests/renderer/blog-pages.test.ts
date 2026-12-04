import { describe, expect, it } from "vitest";
import { pageSlugs, planPage, siteSlugs } from "@/renderer";
import { renderPageHtml, renderSiteHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { at, editedSpec, fixtureSpec } from "./helpers";

/**
 * P8.4b: the post list in pages of `blog.settings.postsPerPage`. The
 * restaurant's blog ("Find us") has two published posts; at one per page the
 * list has two pages: the blog's page itself, and `visit/find-us/page/2`.
 */
const paged = editedSpec("valid-restaurant", (s) => {
  at(s, "blog", "settings").postsPerPage = 1;
});
const options = { sectionCss: readSectionCss() };

const BLOG = "visit/find-us";
const PAGE_2 = "visit/find-us/page/2";

describe("the list's pages among the site's addresses", () => {
  it("come after the spec's pages and before the posts' pages", () => {
    expect(siteSlugs(paged)).toEqual([
      ...pageSlugs(paged),
      PAGE_2,
      "visit/find-us/summer-menu",
      "visit/find-us/new-oven",
    ]);
  });

  it("are only the blog's page when the posts fit on one page", () => {
    expect(siteSlugs(fixtureSpec("valid-restaurant"))).not.toContain(PAGE_2);
  });

  it("are counted from the published posts only (a draft takes no place)", () => {
    const twoPerPage = editedSpec("valid-restaurant", (s) => {
      at(s, "blog", "settings").postsPerPage = 2;
    });
    // Two published and a draft: one page.
    expect(siteSlugs(twoPerPage)).not.toContain(PAGE_2);
  });
});

describe("a list page's plan", () => {
  const first = planPage(paged, BLOG);
  const second = planPage(paged, PAGE_2);

  it("shows the posts of its page, newest first", () => {
    expect(first.context.blog.posts.map((e) => e.post.id)).toEqual([
      "post_summer",
    ]);
    expect(second.context.blog.posts.map((e) => e.post.id)).toEqual([
      "post_oven",
    ]);
  });

  it("draws the blog page's sections again, around the posts of that page", () => {
    expect(second.main.map((s) => s.id)).toEqual(first.main.map((s) => s.id));
    expect(second.footers.map((s) => s.id)).toEqual(
      first.footers.map((s) => s.id),
    );
    expect(second.post).toBeNull();
  });

  it("knows which page it is and the address of every page", () => {
    expect(first.context.blog.pagination).toEqual({
      current: 1,
      pages: [
        { number: 1, href: `/${BLOG}` },
        { number: 2, href: `/${PAGE_2}` },
      ],
    });
    expect(second.context.blog.pagination?.current).toBe(2);
  });

  it("writes the addresses from where it is, for the export", () => {
    const relative = planPage(paged, PAGE_2, { links: "relative" });
    expect(relative.context.blog.pagination?.pages.map((p) => p.href)).toEqual([
      `../../../../${BLOG}/`,
      `../../../../${PAGE_2}/`,
    ]);
    expect(relative.filePath).toBe(`${PAGE_2}/index.html`);
  });

  it("names the page in its title, and marks no header link as current", () => {
    expect(second.head.title).toBe(
      paged.meta.seo.titleTemplate.replace("%s", "Find us, page 2"),
    );
    expect(second.navigation.some((item) => item.current)).toBe(false);
    // Page 1 is the blog's own page: its title and its header link as before.
    expect(first.head.title).toBe(
      paged.meta.seo.titleTemplate.replace("%s", "Find us"),
    );
  });

  it("has no pagination where the posts fit on one page, on a post's page or elsewhere", () => {
    const one = fixtureSpec("valid-restaurant");
    expect(planPage(one, BLOG).context.blog.pagination).toBeNull();
    expect(
      planPage(paged, "visit/find-us/summer-menu").context.blog.pagination,
    ).toBeNull();
    expect(planPage(paged, "").context.blog.pagination).toBeNull();
  });

  it("refuses a list page that does not exist", () => {
    expect(() => planPage(paged, "visit/find-us/page/3")).toThrow(RangeError);
    expect(() => planPage(paged, "visit/find-us/page/1")).toThrow(RangeError);
    expect(() => planPage(fixtureSpec("valid-restaurant"), PAGE_2)).toThrow(
      RangeError,
    );
  });
});

describe("the list's pages as HTML", () => {
  it("shows only that page's posts and a menu of the pages", () => {
    const html = renderPageHtml(paged, PAGE_2, options);
    expect(html).toContain("Our new oven");
    expect(html).not.toContain("The summer menu is here");
    expect(html).toMatch(/<nav[^>]*aria-label="Pages of the blog"/);
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>2<\/a>/);
  });

  it("writes every list page as a file of the export", () => {
    const files = renderSiteHtml(paged, { ...options, links: "relative" }).map(
      (page) => page.filePath,
    );
    expect(files).toContain(`${PAGE_2}/index.html`);
  });
});
