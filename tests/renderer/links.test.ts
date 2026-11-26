import { describe, expect, it } from "vitest";
import { createHrefOf, pageFilePath, pageHref } from "@/renderer";
import { fixtureSpec } from "./helpers";

describe("pageHref, links from the site root", () => {
  it.each([
    ["", "", "/"],
    ["", "about", "/about"],
    ["about", "", "/"],
    ["a/b", "visit/find-us", "/visit/find-us"],
  ])("from %j to %j is %j", (from, to, href) => {
    expect(pageHref(from, to)).toBe(href);
    expect(pageHref(from, to, { links: "root" })).toBe(href);
  });

  it("puts the base path in front, without a trailing slash", () => {
    expect(pageHref("", "", { basePath: "/dev/site/x" })).toBe("/dev/site/x");
    expect(pageHref("", "about", { basePath: "/dev/site/x" })).toBe(
      "/dev/site/x/about",
    );
    expect(pageHref("", "about", { basePath: "/x/" })).toBe("/x/about");
    expect(pageHref("", "", { basePath: "/" })).toBe("/");
    expect(pageHref("", "", { basePath: "" })).toBe("/");
  });

  it.each(["x", "/a b", "/a?b", "/a#b"])("refuses the base path %j", (base) => {
    expect(() => pageHref("", "", { basePath: base })).toThrow(RangeError);
  });
});

describe("pageHref, relative links for the export", () => {
  it.each([
    ["", "", "./"],
    ["", "about", "about/"],
    ["about", "", "../"],
    ["about", "contact", "../contact/"],
    ["about", "about", "../about/"],
    ["a/b", "", "../../"],
    ["a/b", "a/c", "../../a/c/"],
    ["", "visit/find-us", "visit/find-us/"],
  ])("from %j to %j is %j", (from, to, href) => {
    expect(pageHref(from, to, { links: "relative" })).toBe(href);
  });

  it("ignores the base path (the export may sit in any folder)", () => {
    expect(pageHref("", "about", { links: "relative", basePath: "/x" })).toBe(
      "about/",
    );
  });
});

describe("pageFilePath", () => {
  it("is the index.html of the page's folder", () => {
    expect(pageFilePath("")).toBe("index.html");
    expect(pageFilePath("about")).toBe("about/index.html");
    expect(pageFilePath("visit/find-us")).toBe("visit/find-us/index.html");
  });
});

describe("createHrefOf", () => {
  const spec = fixtureSpec("valid-restaurant");
  const home = { slug: "" };
  const visit = { slug: "visit/find-us" };

  it("writes a page target as the page's address", () => {
    const hrefOf = createHrefOf(spec, home);
    expect(hrefOf({ kind: "page", pageId: "page_home" })).toBe("/");
    expect(hrefOf({ kind: "page", pageId: "page_menu" })).toBe("/menu");
    expect(hrefOf({ kind: "page", pageId: "page_visit" })).toBe(
      "/visit/find-us",
    );
  });

  it("writes it relative to the page that holds the link", () => {
    const hrefOf = createHrefOf(spec, visit, { links: "relative" });
    expect(hrefOf({ kind: "page", pageId: "page_home" })).toBe("../../");
    expect(hrefOf({ kind: "page", pageId: "page_menu" })).toBe("../../menu/");
  });

  it("keeps an anchor as #id and an external URL as it is, in both styles", () => {
    for (const links of ["root", "relative"] as const) {
      const hrefOf = createHrefOf(spec, visit, { links });
      expect(hrefOf({ kind: "anchor", anchorId: "contact" })).toBe("#contact");
      expect(
        hrefOf({ kind: "external", url: "https://example.org/x?y=1" }),
      ).toBe("https://example.org/x?y=1");
    }
  });

  it("throws for a page the spec does not have (a validated spec cannot)", () => {
    const hrefOf = createHrefOf(spec, home);
    expect(() => hrefOf({ kind: "page", pageId: "page_nope" })).toThrow(
      RangeError,
    );
  });
});
