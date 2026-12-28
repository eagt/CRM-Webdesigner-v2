import { describe, expect, it } from "vitest";
import { robotsTxt, sitemapXml } from "@/renderer/seo";

// P11.4: the text of sitemap.xml and robots.txt.

describe("sitemapXml", () => {
  it("writes one url element per address, in order", () => {
    expect(sitemapXml(["https://a.example", "https://a.example/b"])).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        "  <url><loc>https://a.example</loc></url>\n" +
        "  <url><loc>https://a.example/b</loc></url>\n" +
        "</urlset>\n",
    );
  });
  it("escapes XML characters in an address", () => {
    expect(sitemapXml(["https://a.example/p?x=1&y=<2>"])).toContain(
      "<loc>https://a.example/p?x=1&amp;y=&lt;2&gt;</loc>",
    );
  });
  it("is a valid empty urlset with no address", () => {
    expect(sitemapXml([])).toContain("</urlset>");
  });
});

describe("robotsTxt", () => {
  it("names the sitemap when there is an address", () => {
    expect(robotsTxt("https://a.example")).toBe(
      "User-agent: *\nAllow: /\n\nSitemap: https://a.example/sitemap.xml\n",
    );
  });
  it("names none without one", () => {
    expect(robotsTxt(null)).toBe("User-agent: *\nAllow: /\n");
  });
});
