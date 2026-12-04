import { describe, expect, it } from "vitest";
import { pageSlugs, planPage, siteSlugs } from "@/renderer";
import { renderPageHtml, renderSiteHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { at, editedSpec, fixtureSpec } from "./helpers";

/**
 * P8.4a: the blog on the site. The restaurant fixture's "Find us" page holds
 * the post list (a `blogPost` section), so it is the blog's page: its two
 * published posts get a page each under it, and its draft gets nothing.
 */
const restaurant = fixtureSpec("valid-restaurant");
const sectionCss = readSectionCss();
const options = { sectionCss };

const SUMMER = "visit/find-us/summer-menu";
const OVEN = "visit/find-us/new-oven";
const DRAFT_SLUG = "visit/find-us/christmas-booking";

describe("the site's addresses", () => {
  it("are the pages, then a page for each published post, newest first", () => {
    expect(siteSlugs(restaurant)).toEqual([
      ...pageSlugs(restaurant),
      SUMMER,
      OVEN,
    ]);
  });

  it("have no post pages when no page shows the post list", () => {
    const hidden = editedSpec("valid-restaurant", (s) => {
      for (const section of at(s, "pages", 2).sections as {
        type: string;
        visible: boolean;
      }[])
        if (section.type === "blogPost") section.visible = false;
    });
    expect(siteSlugs(hidden)).toEqual(pageSlugs(hidden));
  });

  it("are only the pages for a site with no posts", () => {
    const studio = fixtureSpec("valid-studio");
    expect(siteSlugs(studio)).toEqual(pageSlugs(studio));
  });
});

describe("a post's page plan", () => {
  const plan = planPage(restaurant, SUMMER);

  it("holds the post and no sections of its own", () => {
    expect(plan.post?.id).toBe("post_summer");
    expect(plan.main).toEqual([]);
    expect(plan.groups).toBeNull();
  });

  it("keeps the blog page's footer", () => {
    const blog = planPage(restaurant, "visit/find-us");
    expect(plan.footers.map((s) => s.id)).toEqual(
      blog.footers.map((s) => s.id),
    );
  });

  it("is written to its own folder in an export", () => {
    expect(plan.filePath).toBe(`${SUMMER}/index.html`);
    expect(plan.page.slug).toBe(SUMMER);
  });

  it("has the post's title, excerpt and cover in the head", () => {
    expect(plan.head.title).toBe(
      restaurant.meta.seo.titleTemplate.replace(
        "%s",
        "The summer menu is here",
      ),
    );
    expect(plan.head.description).toBe(
      "Tomatoes, basil and a new burrata pizza.",
    );
    expect(plan.head.ogImage?.url).toBe(
      "https://images.casalumi.example/summer.jpg",
    );
  });

  it("falls back to the site's description for a post with no excerpt", () => {
    expect(planPage(restaurant, OVEN).head.description).toBe(
      restaurant.meta.seo.description,
    );
  });

  it("marks no header link as the current page", () => {
    expect(plan.navigation.some((item) => item.current)).toBe(false);
  });

  it("refuses a draft's address: a draft has no page", () => {
    expect(() => planPage(restaurant, DRAFT_SLUG)).toThrow(RangeError);
  });
});

describe("the blog in the section context", () => {
  it("lists the published posts, newest first, with their addresses", () => {
    const { blog } = planPage(restaurant, "", { basePath: "/site" }).context;
    expect(blog.posts.map((entry) => [entry.post.id, entry.href])).toEqual([
      ["post_summer", `/site/${SUMMER}`],
      ["post_oven", `/site/${OVEN}`],
    ]);
    expect(blog.href).toBe("/site/visit/find-us");
    expect(blog.language).toBe(restaurant.meta.language);
  });

  it("writes relative addresses for the export, from the page that holds them", () => {
    const fromPost = planPage(restaurant, SUMMER, { links: "relative" }).context
      .blog;
    expect(fromPost.posts.map((entry) => entry.href)).toEqual([
      `../../../${SUMMER}/`,
      `../../../${OVEN}/`,
    ]);
    expect(fromPost.href).toBe("../../../visit/find-us/");
  });

  it("has no posts and no address on a site that shows no list", () => {
    const { blog } = planPage(fixtureSpec("valid-studio"), "").context;
    expect(blog.posts).toEqual([]);
    expect(blog.href).toBeNull();
  });
});

describe("the blog as HTML", () => {
  const post = renderPageHtml(restaurant, SUMMER, options);

  it("draws the post: title as the page's one h1, meta, cover and Markdown body", () => {
    expect(post.match(/<h1[ >]/g)).toHaveLength(1);
    expect(post).toMatch(/<h1[^>]*>The summer menu is here<\/h1>/);
    expect(post).toContain('<time dateTime="2026-06-01"');
    expect(post).toContain("Marco Esposito");
    expect(post).toMatch(/<h2[^>]*>Summer<\/h2>/);
    expect(post).toContain("<strong>six</strong>");
    expect(post).toContain("<li>Burrata pizza</li>");
  });

  it("lists the published posts on the blog's page, linking to their pages", () => {
    const list = renderPageHtml(restaurant, "visit/find-us", options);
    expect(list).toContain(`href="/${SUMMER}"`);
    expect(list).toContain(`href="/${OVEN}"`);
    expect(list.indexOf("The summer menu is here")).toBeLessThan(
      list.indexOf("Our new oven"),
    );
  });

  it("never shows a draft, on the live site or in the export", () => {
    for (const links of ["root", "relative"] as const) {
      const site = renderSiteHtml(restaurant, { ...options, links });
      expect(site.map((page) => page.slug)).not.toContain(DRAFT_SLUG);
      for (const page of site) {
        expect(page.html).not.toContain("Christmas bookings");
        expect(page.html).not.toContain("christmas-booking");
      }
    }
  });

  it("writes every post page as a file of the export", () => {
    const site = renderSiteHtml(restaurant, { ...options, links: "relative" });
    expect(site.map((page) => page.filePath)).toEqual([
      "index.html",
      "menu/index.html",
      "visit/find-us/index.html",
      `${SUMMER}/index.html`,
      `${OVEN}/index.html`,
    ]);
  });

  it("is the same bytes every time", () => {
    expect(renderPageHtml(structuredClone(restaurant), SUMMER, options)).toBe(
      post,
    );
  });
});
