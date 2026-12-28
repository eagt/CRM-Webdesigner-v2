import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PUBLIC_SITE_BASE,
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
  it("has a seam for a host (P11.3), which finds nothing yet", () => {
    expect(lookupFromRequest({ host: "example.com" })).toEqual({
      by: "host",
      host: "example.com",
    });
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
  it("returns null for a host, until P11.3", async () => {
    expect(
      await loadPublishedSite(dbWith([row]), { by: "host", host: "a.com" }),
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
