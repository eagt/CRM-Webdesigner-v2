import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PUBLIC_SITE_BASE,
  hostFromHeader,
  liveHostFor,
  publicRedirect,
  publicSiteUrl,
  siteUrlFor,
  servePublicSeo,
  lookupFromRequest,
  loadPublishedSite,
  publicHeaders,
  publicSitesEnabled,
  servePublicPage,
  slugFromSegments,
} from "@/crm/public-site";
import { renderPageHtml } from "@/renderer/html";
import type { SiteSpec } from "@/spec";

// P11.2: serving a published site. Pure parts: the switch, the lookup, the
// page address, the headers, and that the served page is the renderer's output.

const SITE = "5b0e6f1a-3c1d-4a53-9d0a-0f3a8f4f7a11";
const studio = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
) as SiteSpec;
const css = ["body{margin:0}"];

describe("the switch", () => {
  it("is off unless PUBLIC_SITES_ENABLED is exactly true", () => {
    expect(publicSitesEnabled({})).toBe(false);
    expect(publicSitesEnabled({ PUBLIC_SITES_ENABLED: "" })).toBe(false);
    expect(publicSitesEnabled({ PUBLIC_SITES_ENABLED: "1" })).toBe(false);
    expect(publicSitesEnabled({ PUBLIC_SITES_ENABLED: "TRUE" })).toBe(false);
    expect(publicSitesEnabled({ PUBLIC_SITES_ENABLED: "true" })).toBe(true);
  });
});

describe("the lookup", () => {
  it("finds a site by its id", () => {
    expect(lookupFromRequest({ siteId: SITE })).toEqual({
      by: "id",
      siteId: SITE,
    });
  });
  it("refuses anything that is not a uuid", () => {
    for (const siteId of ["", "abc", "../etc", `${SITE}x`, "1; drop table"]) {
      expect(lookupFromRequest({ siteId })).toBeNull();
    }
  });
  it("finds a site by the host of the request (P11.3)", () => {
    expect(lookupFromRequest({ host: "example.com" })).toEqual({
      by: "host",
      host: "example.com",
    });
    expect(lookupFromRequest({ host: "WWW.Example.com:443" })).toEqual({
      by: "host",
      host: "www.example.com",
    });
  });
  it("refuses a host that is not a hostname", () => {
    for (const host of [
      "",
      "a b.com",
      "x/y.com",
      "[::1]",
      "a..com",
      "localhost",
    ]) {
      expect(lookupFromRequest({ host })).toBeNull();
    }
  });
});

describe("the Host header", () => {
  it("is lower-cased, with the port and a trailing dot dropped", () => {
    expect(hostFromHeader("WWW.Example.com:3000")).toBe("www.example.com");
    expect(hostFromHeader("example.com.")).toBe("example.com");
  });
  it("is null when missing, empty or not a hostname", () => {
    expect(hostFromHeader(undefined)).toBeNull();
    expect(hostFromHeader("")).toBeNull();
    expect(hostFromHeader("a b")).toBeNull();
    expect(hostFromHeader("a,b.com")).toBeNull();
  });
});

describe("the page address", () => {
  it("is the home page for no segments", () => {
    expect(slugFromSegments(undefined)).toBe("");
    expect(slugFromSegments([])).toBe("");
  });
  it("joins segments", () => {
    expect(slugFromSegments(["visit", "find-us"])).toBe("visit/find-us");
    expect(slugFromSegments("about")).toBe("about");
  });
  it("refuses dot segments, empty segments and odd characters", () => {
    for (const bad of [
      [".."],
      ["a", ""],
      ["a", "."],
      ["a%2fb"],
      ["a\\b"],
      ["a\0"],
    ]) {
      expect(slugFromSegments(bad)).toBeNull();
    }
  });
});

describe("the headers", () => {
  it("lets the browser always ask again and the CDN keep a page for 30 seconds only", () => {
    const h = publicHeaders("page");
    expect(h["Cache-Control"]).toBe(
      "public, max-age=0, s-maxage=30, stale-while-revalidate=0",
    );
    expect(h["Content-Type"]).toBe("text/html; charset=utf-8");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
  });
  it("never caches a missing site, so publishing shows at once", () => {
    expect(publicHeaders("missing")["Cache-Control"]).toBe("no-store");
  });
});

describe("serving a page", () => {
  const opts = { sectionCss: css };
  it("is the renderer's HTML of that spec, under the site's own address", () => {
    const served = servePublicPage(studio, SITE, "", opts);
    expect(served).toBe(
      renderPageHtml(studio, "", {
        sectionCss: css,
        basePath: `${PUBLIC_SITE_BASE}/${SITE}`,
        fonts: "self", // X.33: the served page's fonts are on its own address
      }),
    );
  });
  it("finishes the markup (no raw styled-word marks)", () => {
    const html = servePublicPage(studio, SITE, "", opts) ?? "";
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).not.toMatch(/\{\{|\}\}/);
  });
  it("finds nothing for a slug the site does not have", () => {
    expect(servePublicPage(studio, SITE, "no-such-page", opts)).toBeNull();
  });
});

describe("loading the published spec", () => {
  const row = { site_id: SITE, organisation_id: "o", version: 3, spec: studio };
  const dbWith = (data: unknown, error: unknown = null) =>
    ({ rpc: async () => ({ data, error }) }) as never;

  it("returns the version the database function names", async () => {
    const got = await loadPublishedSite(dbWith([row]), {
      by: "id",
      siteId: SITE,
    });
    expect(got).toEqual({ siteId: SITE, version: 3, spec: studio });
  });
  it("returns null when nothing is published", async () => {
    expect(
      await loadPublishedSite(dbWith([]), { by: "id", siteId: SITE }),
    ).toBeNull();
  });
  it("reads a host through published_site_by_host", async () => {
    const asked: Array<[string, unknown]> = [];
    const db = {
      rpc: async (name: string, args: unknown) => {
        asked.push([name, args]);
        return { data: [row], error: null };
      },
    } as never;
    const got = await loadPublishedSite(db, { by: "host", host: "a.com" });
    expect(got?.siteId).toBe(SITE);
    expect(asked).toEqual([["published_site_by_host", { p_host: "a.com" }]]);
  });
  it("returns null for a host nobody has verified", async () => {
    expect(
      await loadPublishedSite(dbWith([]), { by: "host", host: "a.com" }),
    ).toBeNull();
  });
  it("throws on a database error, so it is never read as not found", async () => {
    await expect(
      loadPublishedSite(dbWith(null, { message: "down" }), {
        by: "id",
        siteId: SITE,
      }),
    ).rejects.toThrow();
  });
  it("returns null for a stored spec that is not valid", async () => {
    const bad = { ...row, spec: { nope: true } };
    expect(
      await loadPublishedSite(dbWith([bad]), { by: "id", siteId: SITE }),
    ).toBeNull();
  });
});

// P11.4: SEO output of the served site.

describe("the site's own address", () => {
  it("is APP_URL plus /live/<id>, without a trailing slash", () => {
    expect(publicSiteUrl(SITE, { APP_URL: "https://app.example" })).toBe(
      `https://app.example/live/${SITE}`,
    );
    expect(publicSiteUrl(SITE, { APP_URL: " https://app.example/ " })).toBe(
      `https://app.example/live/${SITE}`,
    );
  });
  it("is null when APP_URL is missing or not an http(s) address", () => {
    expect(publicSiteUrl(SITE, {})).toBeNull();
    expect(publicSiteUrl(SITE, { APP_URL: "javascript:alert(1)" })).toBeNull();
    expect(publicSiteUrl(SITE, { APP_URL: "not a url" })).toBeNull();
  });
});

describe("canonical address on a served page", () => {
  const siteUrl = `https://app.example/live/${SITE}`;
  it("is written when the site has an address, and not otherwise", () => {
    const withUrl =
      servePublicPage(studio, SITE, "", { sectionCss: css, siteUrl }) ?? "";
    expect(withUrl).toContain(`<link rel="canonical" href="${siteUrl}"/>`);
    const noDomain = structuredClone(studio);
    delete noDomain.meta.domain;
    const without =
      servePublicPage(noDomain, SITE, "", { sectionCss: css }) ?? "";
    expect(without).not.toContain('rel="canonical"');
  });
});

describe("sitemap.xml and robots.txt", () => {
  const siteUrl = `https://app.example/live/${SITE}`;
  it("lists every served page at its absolute address", () => {
    const xml = servePublicSeo(studio, "sitemap.xml", siteUrl) ?? "";
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain(`<loc>${siteUrl}</loc>`);
    expect(xml).toContain(`<loc>${siteUrl}/services</loc>`);
  });
  it("leaves out a page marked noindex", () => {
    const spec = structuredClone(studio);
    spec.pages.find((p) => p.slug === "services")!.seo = { noIndex: true };
    const xml = servePublicSeo(spec, "sitemap.xml", siteUrl) ?? "";
    expect(xml).not.toContain("/services<");
    expect(xml).toContain(`<loc>${siteUrl}</loc>`);
  });
  it("lists only the home page of a one-page site", () => {
    const spec = structuredClone(studio);
    spec.meta.layout = "single";
    const xml = servePublicSeo(spec, "sitemap.xml", siteUrl) ?? "";
    expect(xml.match(/<loc>/g)).toHaveLength(1);
  });
  it("robots.txt allows crawling and names the sitemap", () => {
    expect(servePublicSeo(studio, "robots.txt", siteUrl)).toBe(
      `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
    );
  });
  it("has no sitemap without an address, and robots.txt then names none", () => {
    expect(servePublicSeo(studio, "sitemap.xml", null)).toBeNull();
    expect(servePublicSeo(studio, "robots.txt", null)).toBe(
      "User-agent: *\nAllow: /\n",
    );
  });
});

describe("redirects of the served site", () => {
  const withRedirects = () => {
    const spec = structuredClone(studio);
    spec.redirects = [
      { from: "/old-services", to: "/services" },
      { from: "/moved", to: "https://new.example/moved" },
    ];
    return spec;
  };
  it("sends an old path to the new page under the site's address, status 301", () => {
    expect(publicRedirect(withRedirects(), SITE, "old-services")).toEqual({
      status: 301,
      location: `${PUBLIC_SITE_BASE}/${SITE}/services`,
    });
  });
  it("sends a domain move to its full address", () => {
    expect(publicRedirect(withRedirects(), SITE, "moved")).toEqual({
      status: 301,
      location: "https://new.example/moved",
    });
  });
  it("is null for a path with no rule", () => {
    expect(publicRedirect(withRedirects(), SITE, "services")).toBeNull();
    expect(publicRedirect(withRedirects(), SITE, "")).toBeNull();
  });
});

// P11.3: a site served at the root of its own host.

describe("serving at the root of a host", () => {
  const siteUrl = "https://www.client.example";
  it("links pages from the root, with no /live/<id> in front", () => {
    const html =
      servePublicPage(studio, SITE, "", {
        sectionCss: css,
        siteUrl,
        basePath: "",
      }) ?? "";
    expect(html).toContain(`<link rel="canonical" href="${siteUrl}"/>`);
    expect(html).toContain('href="/services"');
    expect(html).not.toContain(`/live/${SITE}`);
  });
  it("redirects to a path at the root, a full address kept", () => {
    const spec = structuredClone(studio);
    spec.redirects = [
      { from: "/old-services", to: "/services" },
      { from: "/moved", to: "https://new.example/moved" },
    ];
    expect(publicRedirect(spec, SITE, "old-services", "")).toEqual({
      status: 301,
      location: "/services",
    });
    expect(publicRedirect(spec, SITE, "moved", "")).toEqual({
      status: 301,
      location: "https://new.example/moved",
    });
  });
  it("sends the root's own redirect to / for a rule that targets the home page", () => {
    const spec = structuredClone(studio);
    spec.redirects = [{ from: "/start", to: "/" }];
    expect(publicRedirect(spec, SITE, "start", "")?.location).toBe("/");
  });
  it("lists the host's pages in the sitemap and names it in robots.txt", () => {
    expect(servePublicSeo(studio, "sitemap.xml", siteUrl)).toContain(
      `<loc>${siteUrl}/services</loc>`,
    );
    expect(servePublicSeo(studio, "robots.txt", siteUrl)).toContain(
      `Sitemap: ${siteUrl}/sitemap.xml`,
    );
  });
});

describe("the address a site names as its own", () => {
  const env = { APP_URL: "https://app.example" };
  it("is the live host when there is one", () => {
    expect(siteUrlFor(SITE, "www.client.example", env)).toBe(
      "https://www.client.example",
    );
  });
  it("is our own address when there is no live host", () => {
    expect(siteUrlFor(SITE, null, env)).toBe(
      `https://app.example/live/${SITE}`,
    );
    expect(siteUrlFor(SITE, null, {})).toBeNull();
  });
});

describe("the live host of a site", () => {
  it("is what site_live_host answers", async () => {
    const asked: Array<[string, unknown]> = [];
    const db = {
      rpc: async (name: string, args: unknown) => {
        asked.push([name, args]);
        return { data: "www.client.example", error: null };
      },
    } as never;
    expect(await liveHostFor(db, SITE)).toBe("www.client.example");
    expect(asked).toEqual([["site_live_host", { p_site_id: SITE }]]);
  });
  it("is null when there is none, and throws on a database error", async () => {
    expect(
      await liveHostFor(
        { rpc: async () => ({ data: null, error: null }) } as never,
        SITE,
      ),
    ).toBeNull();
    await expect(
      liveHostFor(
        {
          rpc: async () => ({ data: null, error: { message: "down" } }),
        } as never,
        SITE,
      ),
    ).rejects.toThrow();
  });
});
