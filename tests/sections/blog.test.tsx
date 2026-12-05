import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BlogPostView } from "@/sections";
import { expectNoA11yViolations } from "../helpers/axe";
import { at, type Json } from "../spec/helpers";
import { build, renderSection } from "./helpers";

/**
 * P8.4a: the `blogPost` section is the blog's post list; `BlogPostView` is a
 * post's own page. Both get the posts from `context.blog` (the renderer puts
 * only published posts there, newest first, with their addresses).
 */

const cover: Json = {
  id: "media_cover",
  kind: "image",
  url: "https://images.example.com/cover.jpg",
  width: 1200,
  height: 630,
  alt: "Loaves cooling on a rack",
};

const posts: Json[] = [
  {
    id: "post_rye",
    slug: "rye-is-back",
    title: "Rye is back",
    date: "2026-06-01",
    author: "Ana Costa",
    tags: ["bread", "seasonal"],
    category: "news",
    excerpt: "The dark loaf returns on Fridays.",
    cover: "media_cover",
    body: [
      "# A heading written as the top level",
      "",
      "We bake it **every Friday**, with *love*.",
      "",
      "- Rye flour",
      "- Caraway",
      "",
      "1. Mix",
      "2. Wait",
      "",
      "> A quote from the baker.",
      "",
      "See [our shop](https://shop.example.com) or [this](javascript:alert(1)).",
      "",
      "<script>alert('x')</script><b>raw</b>",
      "",
      "![A picture](https://elsewhere.example.com/p.jpg)",
      "",
      "Use `starter` daily.",
    ].join("\n"),
    status: "published",
  },
  {
    id: "post_oven",
    slug: "new-oven",
    title: "Our new oven",
    date: "2026-03-14",
    author: "Ciara Walsh",
    tags: [],
    excerpt: "",
    body: "It arrived on a lorry.",
    status: "published",
  },
];

const withPosts = (spec: Json) => {
  (spec.mediaLibrary as Json[]).push(cover);
  at(spec, "blog").posts = structuredClone(posts);
  at(spec, "blog", "settings").categories = ["news"];
};

const list = (options: Parameters<typeof build<"blogPost">>[2] = {}) =>
  build("blogPost", "default", { spec: withPosts, ...options });

describe("Blog post list (blogPost, default)", () => {
  it("is a region named by its heading, with the introduction", async () => {
    const { container } = renderSection(list());
    const region = screen.getByRole("region", { name: "From the bakery" });
    expect(region.className).toContain("blog--default");
    expect(
      within(region).getByText("News, recipes and the odd disaster."),
    ).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("shows each post as an article, newest first, its title an h3 linking to its page", () => {
    renderSection(list());
    const articles = screen.getAllByRole("article");
    expect(articles).toHaveLength(2);
    const titles = screen.getAllByRole("heading", { level: 3 });
    expect(titles.map((h) => h.textContent)).toEqual([
      "Rye is back",
      "Our new oven",
    ]);
    expect(
      screen.getByRole("link", { name: "Rye is back" }).getAttribute("href"),
    ).toBe("/blog/rye-is-back");
  });

  it("shows the date (machine-readable too), author, category, tags and excerpt", () => {
    renderSection(list());
    const first = screen.getAllByRole("article")[0]!;
    const time = first.querySelector("time");
    expect(time?.getAttribute("datetime")).toBe("2026-06-01");
    expect(time?.textContent).toBe("1 June 2026");
    expect(within(first).getByText(/Ana Costa/)).toBeTruthy();
    expect(within(first).getByText(/news/)).toBeTruthy();
    const tags = within(first).getByRole("list", { name: "Tags" });
    expect(
      within(tags)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["bread", "seasonal"]);
    expect(
      within(first).getByText("The dark loaf returns on Fridays."),
    ).toBeTruthy();
  });

  it("shows the cover as decoration (the title beside it names the post)", () => {
    const { container } = renderSection(list());
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(1);
    expect(images[0]?.getAttribute("alt")).toBe("");
  });

  it("leaves out what a post does not have: no excerpt, tags, category or cover", () => {
    renderSection(list());
    const second = screen.getAllByRole("article")[1]!;
    expect(within(second).queryByRole("list")).toBeNull();
    expect(second.querySelector("img")).toBeNull();
    expect(second.querySelector(".blog__excerpt")).toBeNull();
  });

  it("is named 'Blog' when it has no heading", async () => {
    const { container } = renderSection(list({ replaceContent: {} }));
    expect(screen.getByRole("region", { name: "Blog" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("says so when there are no posts yet", async () => {
    const { container } = renderSection(
      build("blogPost", "default", { replaceContent: {} }),
    );
    expect(screen.getByText("No posts yet.")).toBeTruthy();
    expect(screen.queryByRole("article")).toBeNull();
    await expectNoA11yViolations(container);
  });
});

describe("A post's page (BlogPostView)", () => {
  const built = list();
  const show = (i = 0) =>
    render(
      <main>
        <BlogPostView
          post={built.context.blog.posts[i]!.post}
          context={built.context}
        />
      </main>,
    );

  it("is an article headed by the post's title, the page's h1", async () => {
    const { container } = show();
    const article = screen.getByRole("article");
    expect(within(article).getByRole("heading", { level: 1 }).textContent).toBe(
      "Rye is back",
    );
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it("shows the date, author, category, tags and the cover with its alt text", () => {
    const { container } = show();
    expect(container.querySelector("time")?.getAttribute("datetime")).toBe(
      "2026-06-01",
    );
    expect(screen.getByText(/Ana Costa/)).toBeTruthy();
    expect(screen.getByRole("list", { name: "Tags" })).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Loaves cooling on a rack" }),
    ).toBeTruthy();
  });

  it("draws the Markdown body: a top-level heading as h2, emphasis, lists, quote, code", () => {
    const { container } = show();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "A heading written as the top level",
      }),
    ).toBeTruthy();
    expect(container.querySelector("strong")?.textContent).toBe("every Friday");
    expect(container.querySelector("em")?.textContent).toBe("love");
    expect(container.querySelectorAll(".blog-post__body ul > li")).toHaveLength(
      2,
    );
    expect(container.querySelectorAll(".blog-post__body ol > li")).toHaveLength(
      2,
    );
    expect(container.querySelector("blockquote")?.textContent).toContain(
      "A quote from the baker.",
    );
    expect(container.querySelector("code")?.textContent).toBe("starter");
  });

  it("keeps safe links and drops a script address", () => {
    show();
    expect(
      screen.getByRole("link", { name: "our shop" }).getAttribute("href"),
    ).toBe("https://shop.example.com");
    const unsafe = screen.queryByRole("link", { name: "this" });
    expect(unsafe?.getAttribute("href") ?? "").not.toContain("javascript");
  });

  it("never draws raw HTML from the body", () => {
    const { container } = show();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector(".blog-post__body b")).toBeNull();
  });

  it("draws no picture from the body (only the cover, from the media library)", () => {
    const { container } = show();
    expect(
      [...container.querySelectorAll("img")].map((img) =>
        img.getAttribute("src"),
      ),
    ).toEqual(["https://images.example.com/cover.jpg"]);
  });

  it("draws a library image the body names as media:<id>, with the library's alt text, and drops any other picture (P8.5b)", async () => {
    const pictured = build("blogPost", "default", {
      spec: (spec) => {
        withPosts(spec);
        (at(spec, "blog").posts as Json[]).push({
          id: "post_pic",
          slug: "pictures",
          title: "Pictures",
          date: "2026-07-01",
          author: "Ana Costa",
          tags: [],
          excerpt: "",
          body: [
            "Before ![words typed here](media:media_cover) after.",
            "",
            "![](media:media_unknown)",
            "",
            "![x](https://elsewhere.example.com/p.jpg)",
          ].join("\n"),
          status: "published",
        });
      },
    });
    const post = pictured.context.blog.posts.find(
      (e) => e.post.id === "post_pic",
    )!.post;
    const { container } = render(
      <main>
        <BlogPostView post={post} context={pictured.context} />
      </main>,
    );
    const body = container.querySelector(".blog-post__body")!;
    const images = [...body.querySelectorAll("img")];
    expect(images.map((img) => img.getAttribute("src"))).toEqual([
      "https://images.example.com/cover.jpg",
    ]);
    // The library's alt text, not the words in the Markdown.
    expect(images[0].getAttribute("alt")).toBe("Loaves cooling on a rack");
    expect(body.textContent).toContain("Before");
    expect(body.textContent).toContain("after.");
    await expectNoA11yViolations(container);
  });

  it("links back to the list of posts", () => {
    show();
    expect(
      screen.getByRole("link", { name: "All posts" }).getAttribute("href"),
    ).toBe("/blog");
  });

  it("leaves out what the post does not have", async () => {
    const { container } = show(1);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.queryByRole("list", { name: "Tags" })).toBeNull();
    expect(screen.getByText("It arrived on a lorry.")).toBeTruthy();
    await expectNoA11yViolations(container);
  });
});

describe("Blog post list: the menu of its pages (P8.4b)", () => {
  const pages = [1, 2, 3].map((number) => ({
    number,
    href: number === 1 ? "/blog" : `/blog/page/${number}`,
  }));
  const onPage = (current: number, content?: Json) => {
    const built = list(content ? { replaceContent: content } : {});
    return renderSection({
      ...built,
      context: {
        ...built.context,
        blog: { ...built.context.blog, pagination: { current, pages } },
      },
    });
  };
  const menu = () =>
    screen.getByRole("navigation", { name: "Pages of From the bakery" });

  it("is a named menu with a link to every page, the current one marked", async () => {
    const { container } = onPage(2);
    const links = within(menu()).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual([
      "Newer posts",
      "1",
      "2",
      "3",
      "Older posts",
    ]);
    const current = within(menu()).getByRole("link", { name: "Page 2" });
    expect(current.getAttribute("aria-current")).toBe("page");
    expect(
      within(menu())
        .getAllByRole("link", { name: /^Page / })
        .filter((a) => a.hasAttribute("aria-current")),
    ).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it("links newer to the page before and older to the page after", () => {
    onPage(2);
    const newer = within(menu()).getByRole("link", { name: "Newer posts" });
    const older = within(menu()).getByRole("link", { name: "Older posts" });
    expect(newer.getAttribute("href")).toBe("/blog");
    expect(newer.getAttribute("rel")).toBe("prev");
    expect(older.getAttribute("href")).toBe("/blog/page/3");
    expect(older.getAttribute("rel")).toBe("next");
  });

  it("has no newer link on the first page and no older link on the last", () => {
    const { unmount } = onPage(1);
    expect(
      within(menu()).queryByRole("link", { name: "Newer posts" }),
    ).toBeNull();
    unmount();
    onPage(3);
    expect(
      within(menu()).queryByRole("link", { name: "Older posts" }),
    ).toBeNull();
  });

  it("is named after the blog when the list has no heading", () => {
    onPage(1, {});
    expect(
      screen.getByRole("navigation", { name: "Pages of the blog" }),
    ).toBeTruthy();
  });

  it("is not there when the posts fit on one page", () => {
    renderSection(list());
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});

/**
 * P8.8: a post's category links to its category's page (the renderer gives
 * the address of each category that has one), and a category's page is the
 * list again, headed by the category.
 */
describe("Blog: a post's category links to its page (P8.8)", () => {
  it("is a link in the post list's meta line", async () => {
    const { container } = renderSection(list());
    const first = screen.getAllByRole("article")[0]!;
    const link = within(first).getByRole("link", { name: "news" });
    expect(link.getAttribute("href")).toBe("/blog/category/news");
    expect(link.closest("p")?.textContent).toContain("In news");
    expect(link.hasAttribute("aria-current")).toBe(false);
    await expectNoA11yViolations(container);
  });

  it("is a link on the post's own page", async () => {
    const built = list();
    const { container } = render(
      <main>
        <BlogPostView
          post={built.context.blog.posts[0]!.post}
          context={built.context}
        />
      </main>,
    );
    expect(
      screen.getByRole("link", { name: "news" }).getAttribute("href"),
    ).toBe("/blog/category/news");
    await expectNoA11yViolations(container);
  });

  it("stays plain text when its category has no page (a draft's, in the editor's preview)", () => {
    const built = list();
    renderSection({
      ...built,
      context: {
        ...built.context,
        blog: { ...built.context.blog, categories: [] },
      },
    });
    const first = screen.getAllByRole("article")[0]!;
    expect(within(first).getByText(/In news/)).toBeTruthy();
    expect(within(first).queryByRole("link", { name: "news" })).toBeNull();
  });
});

describe("Blog: a category's page (P8.8)", () => {
  const onCategory = () => {
    const built = list();
    return renderSection({
      ...built,
      context: {
        ...built.context,
        blog: {
          ...built.context.blog,
          posts: built.context.blog.posts.slice(0, 1),
          category: "news",
        },
      },
    });
  };

  it("is headed by the category, not by the list's heading and introduction", async () => {
    const { container } = onCategory();
    const region = screen.getByRole("region", { name: "Posts in news" });
    expect(within(region).getByRole("heading", { level: 2 }).textContent).toBe(
      "Posts in news",
    );
    expect(screen.queryByText("From the bakery")).toBeNull();
    expect(
      screen.queryByText("News, recipes and the odd disaster."),
    ).toBeNull();
    expect(screen.getAllByRole("article")).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it("marks the category's own link as the current page, and links back to all posts", () => {
    onCategory();
    const link = screen.getByRole("link", { name: "news" });
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(
      screen.getByRole("link", { name: "All posts" }).getAttribute("href"),
    ).toBe("/blog");
  });

  it("names its menu of pages after the category", () => {
    const built = list();
    renderSection({
      ...built,
      context: {
        ...built.context,
        blog: {
          ...built.context.blog,
          category: "news",
          pagination: {
            current: 1,
            pages: [
              { number: 1, href: "/blog/category/news" },
              { number: 2, href: "/blog/category/news/page/2" },
            ],
          },
        },
      },
    });
    expect(
      screen.getByRole("navigation", { name: "Pages of Posts in news" }),
    ).toBeTruthy();
  });

  it("has no All posts link on the blog's own list", () => {
    renderSection(list());
    expect(screen.queryByRole("link", { name: "All posts" })).toBeNull();
  });
});
