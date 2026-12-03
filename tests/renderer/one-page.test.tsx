import { describe, expect, it } from "vitest";
import { planPage, siteCss } from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { siteSpecSchema } from "@/spec";
import { editedSpec, fixtureSpec } from "./helpers";

// One-page sites: every page of the spec is a group of one page; the top menu
// shows one group alone, scrolling brings the whole page back. No server, no
// library: one small script that the export carries as it is.

const sectionCss = readSectionCss();
const one = () =>
  editedSpec("valid-studio", (raw) => {
    (raw as unknown as { meta: { layout?: string } }).meta.layout = "single";
  });
const parse = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");

describe("meta.layout", () => {
  it("is optional, and is single or pages", () => {
    const base = JSON.parse(JSON.stringify(one()));
    for (const layout of ["single", "pages"]) {
      base.meta.layout = layout;
      expect(siteSpecSchema.safeParse(base).success, layout).toBe(true);
    }
    delete base.meta.layout;
    expect(siteSpecSchema.safeParse(base).success).toBe(true);
    base.meta.layout = "scroll";
    expect(siteSpecSchema.safeParse(base).success).toBe(false);
  });
});

describe("planPage of a one-page site", () => {
  it("makes one group for each page, in spec order, with the footer last and once", () => {
    const spec = one();
    const plan = planPage(spec, "");
    expect(plan.groups?.map((g) => g.id)).toEqual(
      spec.pages.map((p) =>
        p.slug === "" ? "home" : p.slug.replace(/\//g, "-"),
      ),
    );
    const types = plan.main.map((s) => s.type);
    expect(types).not.toContain("footer");
    expect(plan.footers).toHaveLength(1);
    const expected = spec.pages
      .flatMap((page) => page.sections)
      .filter((section) => section.type !== "footer" && section.visible).length;
    expect(plan.main.length).toBeLessThanOrEqual(expected);
    expect(plan.main.length).toBeGreaterThan(0);
  });

  it("points links to pages inside sections at the groups too (P3.20c: the site is one file)", () => {
    const spec = one();
    const plan = planPage(spec, "");
    const contact = spec.pages.find((p) => p.slug === "contact")!;
    expect(plan.context.hrefOf({ kind: "page", pageId: contact.id })).toBe(
      "#contact",
    );
    expect(
      plan.context.hrefOf({ kind: "external", url: "https://example.com/" }),
    ).toBe("https://example.com/");
    const html = renderPageHtml(spec, "", { sectionCss });
    const links = [...parse(html).querySelectorAll("main a, footer a")].map(
      (a) => a.getAttribute("href") ?? "",
    );
    expect(links.filter((href) => href.startsWith("/"))).toEqual([]);
    expect(links).toContain("#contact");
  });

  it("points the menu's page links at the groups", () => {
    const spec = one();
    const plan = planPage(spec, "");
    const hrefs = plan.navigation.map((n) => n.href);
    expect(hrefs).toContain("#home");
    expect(hrefs.every((h) => h.startsWith("#"))).toBe(true);
  });

  it("is a plain page plan with layout pages (the editor's) or with no layout", () => {
    expect(planPage(one(), "", { layout: "pages" }).groups).toBeNull();
    expect(planPage(fixtureSpec("valid-studio"), "").groups).toBeNull();
  });
});

describe("the page of a one-page site", () => {
  const html = renderPageHtml(one(), "", { sectionCss });
  const doc = parse(html);

  it("wraps each group in an element with its id, inside main", () => {
    const groups = doc.querySelectorAll("main [data-page-group]");
    expect(groups.length).toBe(one().pages.length);
    expect(groups[0]!.id).toBe("home");
  });

  it("carries the script and the 300 ms fade, which is off for reduced motion", () => {
    expect(doc.querySelector("script")?.textContent).toContain(
      "data-page-group",
    );
    const css = siteCss(one().design.tokens, sectionCss);
    expect(css).toMatch(/300ms/);
    expect(css).toMatch(/prefers-reduced-motion/);
    expect(css).toMatch(/data-single/);
  });

  it("has no script and no group on a site without the layout", () => {
    const plain = parse(
      renderPageHtml(fixtureSpec("valid-studio"), "", { sectionCss }),
    );
    expect(plain.querySelector("[data-page-group]")).toBeNull();
    expect(plain.querySelector("script")).toBeNull();
  });
});

describe("the script in a browser", () => {
  function load() {
    const html = renderPageHtml(one(), "", { sectionCss });
    const source = parse(html).querySelector("script")!.textContent!;
    document.body.innerHTML = parse(html).body.innerHTML;
    document.documentElement.removeAttribute("data-theme");
    new Function(source)();
    return {
      main: document.querySelector("main")!,
      groups: [...document.querySelectorAll<HTMLElement>("[data-page-group]")],
      link: (id: string) =>
        document.querySelector<HTMLAnchorElement>(
          `.site-header a[href="#${id}"]`,
        )!,
    };
  }

  it("shows the whole page until a menu link is clicked", () => {
    const { main } = load();
    expect(main.hasAttribute("data-single")).toBe(false);
  });

  it("shows only the clicked group, and says which", () => {
    const { main, groups, link } = load();
    const target = groups[1]!;
    link(target.id).click();
    expect(main.hasAttribute("data-single")).toBe(true);
    expect(groups.filter((g) => g.hasAttribute("data-active"))).toEqual([
      target,
    ]);
  });

  it("brings the whole page back when the visitor scrolls", () => {
    const { main, groups, link } = load();
    link(groups[1]!.id).click();
    // A wheel straight after the click is its own momentum: ignored.
    document.dispatchEvent(new Event("wheel"));
    expect(main.hasAttribute("data-single")).toBe(true);
    return new Promise<void>((done) =>
      setTimeout(() => {
        document.dispatchEvent(new Event("wheel"));
        expect(main.hasAttribute("data-single")).toBe(false);
        expect(groups.some((g) => g.hasAttribute("data-active"))).toBe(false);
        done();
      }, 650),
    );
  });

  it("ignores keys typed into a field", () => {
    const { main, groups, link } = load();
    link(groups[1]!.id).click();
    const field = document.createElement("input");
    document.body.append(field);
    return new Promise<void>((done) =>
      setTimeout(() => {
        field.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
        );
        expect(main.hasAttribute("data-single")).toBe(true);
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
        );
        expect(main.hasAttribute("data-single")).toBe(false);
        done();
      }, 650),
    );
  });
});
