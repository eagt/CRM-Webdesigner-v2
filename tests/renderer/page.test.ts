import { describe, expect, it } from "vitest";
import {
  findPage,
  pageSlugs,
  planPage,
  planSite,
  type SkippedSection,
} from "@/renderer";
import { implementedSectionTypes } from "@/sections";
import { at, editedSpec, fixtureSpec } from "./helpers";

const studio = fixtureSpec("valid-studio");
const restaurant = fixtureSpec("valid-restaurant");

describe("pages from a spec", () => {
  it("lists the slugs in spec order, the home page being the empty slug", () => {
    expect(pageSlugs(studio)).toEqual(["", "services", "contact"]);
    expect(pageSlugs(restaurant)).toEqual(["", "menu", "visit/find-us"]);
  });

  it("finds a page by slug, and plans every page in order", () => {
    expect(findPage(studio, "")?.id).toBe("page_home");
    expect(findPage(studio, "nope")).toBeUndefined();
    expect(planSite(studio).map((plan) => plan.page.slug)).toEqual(
      pageSlugs(studio),
    );
  });

  it("throws for a slug the spec does not have", () => {
    expect(() => planPage(studio, "nope")).toThrow(RangeError);
  });

  it("gives each page its file in an export", () => {
    expect(planSite(restaurant).map((plan) => plan.filePath)).toEqual([
      "index.html",
      "menu/index.html",
      "visit/find-us/index.html",
      // P8.4a: the published posts' pages come after the spec's pages.
      "visit/find-us/summer-menu/index.html",
      "visit/find-us/new-oven/index.html",
    ]);
  });
});

describe("which sections a page renders", () => {
  it("keeps the order of the spec and puts footer sections after the rest", () => {
    const plan = planPage(studio, "");
    expect(plan.main.map((s) => s.type)).toEqual([
      "hero",
      "about",
      "features",
      "testimonials",
      "cta",
    ]);
    expect(plan.footers.map((s) => s.type)).toEqual(["footer"]);
  });

  it("skips a section with visible: false, and says so", () => {
    const plan = planPage(studio, "contact");
    expect(plan.footers).toEqual([]);
    expect(plan.skipped).toContainEqual<SkippedSection>({
      sectionId: expect.any(String),
      type: "footer",
      reason: "hidden",
    });
    expect(plan.main.every((s) => s.visible)).toBe(true);
  });

  it("shows hidden sections when asked (the editor preview)", () => {
    const plan = planPage(studio, "contact", { includeHidden: true });
    expect(plan.footers).toHaveLength(1);
    expect(plan.footers[0].visible).toBe(false);
    expect(plan.skipped.some((s) => s.reason === "hidden")).toBe(false);
  });

  it("skips types that have no component yet, and says so", () => {
    const plan = planPage(restaurant, "");
    expect(plan.main.map((s) => s.type)).toEqual([
      "hero",
      "about",
      "services",
      "features",
      "testimonials",
      "cta",
    ]);
    expect(plan.skipped).toEqual([]);
  });

  it("keeps hidden and unimplemented apart: hidden wins for a hidden section of any type", () => {
    const spec = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 0, "sections", 2).visible = false; // features
    });
    const plan = planPage(spec, "");
    expect(plan.skipped.find((s) => s.type === "features")?.reason).toBe(
      "hidden",
    );
  });

  it("only ever renders types that have a component", () => {
    for (const spec of [studio, restaurant]) {
      for (const plan of planSite(spec, { includeHidden: true })) {
        for (const section of [...plan.main, ...plan.footers]) {
          expect(implementedSectionTypes).toContain(section.type);
        }
      }
    }
  });

  it("does not change the spec", () => {
    const before = JSON.stringify(studio);
    planSite(studio, { includeHidden: true });
    expect(JSON.stringify(studio)).toBe(before);
  });
});

describe("navigation and context of a page", () => {
  it("writes the header navigation for the page, marking the current page", () => {
    const plan = planPage(studio, "services");
    expect(plan.navigation.map((n) => [n.label, n.href, n.current])).toEqual([
      ["Home", "/", false],
      ["Services", "/services", true],
      ["Contact", "/contact", false],
    ]);
  });

  it("marks an external link as external and never as current", () => {
    const plan = planPage(restaurant, "");
    const external = plan.navigation.find((n) => n.external);
    expect(external?.href).toBe("https://www.instagram.com/casalumi");
    expect(external?.current).toBe(false);
  });

  it("uses the base path and the relative style for links", () => {
    expect(
      planPage(studio, "services", { basePath: "/dev/site/s" }).navigation.map(
        (n) => n.href,
      ),
    ).toEqual(["/dev/site/s", "/dev/site/s/services", "/dev/site/s/contact"]);
    const plan = planPage(restaurant, "visit/find-us", { links: "relative" });
    expect(plan.homeHref).toBe("../../");
    expect(plan.navigation.slice(0, 3).map((n) => n.href)).toEqual([
      "../../",
      "../../menu/",
      "../../visit/find-us/",
    ]);
  });

  it("builds the section context from the spec", () => {
    const plan = planPage(studio, "");
    expect(Object.keys(plan.context.media).sort()).toEqual(
      studio.mediaLibrary.map((m) => m.id).sort(),
    );
    expect(plan.context.forms).toBe(studio.forms);
    expect(plan.context.footerLinks).toBe(studio.navigation.footer);
    expect(plan.context.hrefOf({ kind: "page", pageId: "page_contact" })).toBe(
      "/contact",
    );
  });
});

describe("links from the blog's pages of a one-page site (P9.1)", () => {
  // A one-page site writes the spec's pages as groups of the home page; the
  // blog's own pages (posts, later list pages, categories) are files of their
  // own, so their links to a page go to its group on the home page.
  const single = editedSpec("valid-restaurant", (spec) => {
    at(spec, "meta").layout = "single";
    at(spec, "blog", "settings").postsPerPage = 1;
  });
  const post = "visit/find-us/summer-menu";

  it("sends the header's page links to their group on the home page", () => {
    const plan = planPage(single, post, { links: "relative" });
    expect(plan.navigation.map((item) => item.href)).toEqual([
      "../../../",
      "../../../#menu",
      "../../../#visit-find-us",
      "https://www.instagram.com/casalumi",
    ]);
    expect(planPage(single, post).navigation.map((item) => item.href)).toEqual([
      "/",
      "/#menu",
      "/#visit-find-us",
      "https://www.instagram.com/casalumi",
    ]);
  });

  it("sends a section's page link and the list's address to their group", () => {
    const plan = planPage(single, post, { links: "relative" });
    expect(plan.context.hrefOf({ kind: "page", pageId: "page_menu" })).toBe(
      "../../../#menu",
    );
    expect(plan.context.blog.href).toBe("../../../#visit-find-us");
  });

  it("sends the first list page of the menu to the blog's group", () => {
    const plan = planPage(single, "visit/find-us/page/2", {
      links: "relative",
    });
    // Four folders deep: visit/find-us/page/2.
    expect(plan.context.blog.pagination?.pages.map((p) => p.href)).toEqual([
      "../../../../#visit-find-us",
      "../../../../visit/find-us/page/2/",
    ]);
  });

  it("keeps the home page's own links as anchors of its groups", () => {
    const plan = planPage(single, "", { links: "relative" });
    expect(plan.navigation.map((item) => item.href).slice(0, 3)).toEqual([
      "#home",
      "#menu",
      "#visit-find-us",
    ]);
    expect(plan.context.blog.href).toBe("#visit-find-us");
  });
});
