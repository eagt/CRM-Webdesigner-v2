import { describe, expect, it } from "vitest";
import { loadVariants } from "@/app/(site)/dev/site/variants";
import { packageSize, type MediaFetcher } from "@/export/media";
import { buildExportPackage } from "@/export/package";
import {
  exportRedirectFiles,
  HTACCESS_PATH,
  NETLIFY_REDIRECTS_PATH,
  REDIRECT_STATUS,
  REDIRECTS_CSV_PATH,
  redirectRules,
  VERCEL_JSON_PATH,
} from "@/export/redirects";
import { buildStaticSite } from "@/export/static-site";
import { readSectionCss } from "@/renderer/section-css";
import { FIRST_PARTY_DOMAINS, siteSpecSchema, type SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";
import { fetchExportFonts, withFontFaces } from "@/export/fonts";
import { mockFontFetcher } from "../helpers/font-fetcher";
import { invalidFixture } from "../spec/fixtures";

const sectionCss = readSectionCss();
const fetcher: MediaFetcher = { fetch: async () => new Uint8Array(7) };

const onePage = (name: string): SiteSpec => {
  const raw = structuredClone(fixtureSpec(name));
  raw.meta.layout = "single";
  return siteSpecSchema.parse(raw);
};

const withRedirects = (
  name: string,
  redirects: SiteSpec["redirects"],
  layout?: "single",
): SiteSpec => {
  const raw = structuredClone(fixtureSpec(name));
  raw.redirects = redirects;
  if (layout) raw.meta.layout = layout;
  return siteSpecSchema.parse(raw);
};

const fileAt = (files: { path: string; contents: string }[], path: string) => {
  const file = files.find((f) => f.path === path);
  if (!file) throw new Error(`no ${path}`);
  return file.contents;
};

const all = (spec: unknown) => {
  const { site, data } = exportRedirectFiles(spec);
  return [...site, ...data];
};

const sites: [string, () => SiteSpec][] = [
  ["valid-studio", () => fixtureSpec("valid-studio")],
  ["valid-restaurant", () => fixtureSpec("valid-restaurant")],
  ["valid-restaurant as a one-page site", () => onePage("valid-restaurant")],
  ["valid-studio as a one-page site", () => onePage("valid-studio")],
];

describe("exportRedirectFiles: where the files go", () => {
  it("writes the host files in the site folder and the generic CSV in data/", () => {
    expect(REDIRECT_STATUS).toBe(301);
    expect(NETLIFY_REDIRECTS_PATH).toBe("_redirects");
    expect(VERCEL_JSON_PATH).toBe("vercel.json");
    expect(HTACCESS_PATH).toBe(".htaccess");
    expect(REDIRECTS_CSV_PATH).toBe("data/redirects.csv");
    const { site, data } = exportRedirectFiles(fixtureSpec("valid-restaurant"));
    expect(site.map((f) => f.path)).toEqual([
      "_redirects",
      "vercel.json",
      ".htaccess",
    ]);
    expect(data.map((f) => f.path)).toEqual(["data/redirects.csv"]);
  });

  it("writes nothing for a site with no redirects and several pages", () => {
    const spec = loadVariants();
    expect(spec.redirects).toEqual([]);
    expect(exportRedirectFiles(spec)).toEqual({ site: [], data: [] });
    expect(exportRedirectFiles(withRedirects("valid-studio", []))).toEqual({
      site: [],
      data: [],
    });
  });

  it("refuses an invalid spec", () => {
    expect(() => exportRedirectFiles(invalidFixture("bad-variant"))).toThrow();
  });
});

describe("restaurant (several pages): each format's exact contents", () => {
  const files = all(fixtureSpec("valid-restaurant"));

  it("Netlify _redirects: one line each (Netlify matches both slash forms)", () => {
    expect(fileAt(files, "_redirects")).toBe(
      [
        "/menu.php /menu 301",
        "/contact-us /visit/find-us 301",
        "/old https://casalumi.example/menu 301",
        "",
      ].join("\n"),
    );
  });

  it("vercel.json: both slash forms, status 301 (permanent would be 308)", () => {
    const json = fileAt(files, "vercel.json");
    expect(json).toBe(`${JSON.stringify(JSON.parse(json), null, 2)}\n`);
    expect(JSON.parse(json)).toEqual({
      redirects: [
        { source: "/menu.php", destination: "/menu", statusCode: 301 },
        { source: "/menu.php/", destination: "/menu", statusCode: 301 },
        {
          source: "/contact-us",
          destination: "/visit/find-us",
          statusCode: 301,
        },
        {
          source: "/contact-us/",
          destination: "/visit/find-us",
          statusCode: 301,
        },
        {
          source: "/old",
          destination: "https://casalumi.example/menu",
          statusCode: 301,
        },
        {
          source: "/old/",
          destination: "https://casalumi.example/menu",
          statusCode: 301,
        },
      ],
    });
  });

  it(".htaccess: one rule each with an optional slash, NE, inside IfModule", () => {
    expect(fileAt(files, ".htaccess")).toBe(
      [
        "<IfModule mod_rewrite.c>",
        "RewriteEngine On",
        "RewriteRule ^menu\\.php/?$ /menu [R=301,L,NE]",
        "RewriteRule ^contact-us/?$ /visit/find-us [R=301,L,NE]",
        "RewriteRule ^old/?$ https://casalumi.example/menu [R=301,L,NE]",
        "</IfModule>",
        "",
      ].join("\n"),
    );
  });

  it("data/redirects.csv: both slash forms, RFC 4180, CRLF", () => {
    expect(fileAt(files, "data/redirects.csv")).toBe(
      [
        '"from","to","status"',
        '"/menu.php","/menu","301"',
        '"/menu.php/","/menu","301"',
        '"/contact-us","/visit/find-us","301"',
        '"/contact-us/","/visit/find-us","301"',
        '"/old","https://casalumi.example/menu","301"',
        '"/old/","https://casalumi.example/menu","301"',
        "",
      ].join("\r\n"),
    );
  });
});

describe("one-page sites: page targets go to their group", () => {
  it("restaurant: targets become groups, and each page's own path goes to its group", () => {
    expect(redirectRules(onePage("valid-restaurant"))).toEqual([
      { from: "/menu.php", to: "/#menu" },
      { from: "/contact-us", to: "/#visit-find-us" },
      { from: "/old", to: "https://casalumi.example/menu" },
      { from: "/menu", to: "/#menu" },
      { from: "/visit/find-us", to: "/#visit-find-us" },
    ]);
  });

  it("restaurant: every format carries the groups; .htaccess keeps # with NE", () => {
    const files = all(onePage("valid-restaurant"));
    expect(fileAt(files, "_redirects")).toBe(
      [
        "/menu.php /#menu 301",
        "/contact-us /#visit-find-us 301",
        "/old https://casalumi.example/menu 301",
        "/menu /#menu 301",
        "/visit/find-us /#visit-find-us 301",
        "",
      ].join("\n"),
    );
    expect(fileAt(files, ".htaccess")).toContain(
      "RewriteRule ^visit/find-us/?$ /#visit-find-us [R=301,L,NE]\n",
    );
    const vercel = JSON.parse(fileAt(files, "vercel.json")) as {
      redirects: { source: string; destination: string }[];
    };
    expect(vercel.redirects.slice(-4)).toEqual([
      { source: "/menu", destination: "/#menu", statusCode: 301 },
      { source: "/menu/", destination: "/#menu", statusCode: 301 },
      {
        source: "/visit/find-us",
        destination: "/#visit-find-us",
        statusCode: 301,
      },
      {
        source: "/visit/find-us/",
        destination: "/#visit-find-us",
        statusCode: 301,
      },
    ]);
  });

  it("a one-page site with no redirects still writes its page-to-group lines", () => {
    const spec = withRedirects("valid-studio", [], "single");
    expect(redirectRules(spec)).toEqual([
      { from: "/services", to: "/#services" },
      { from: "/contact", to: "/#contact" },
    ]);
    expect(exportRedirectFiles(spec).site).toHaveLength(3);
  });

  it("the home page stays /, a target with a group or query is kept, a stored rule wins over a page line", () => {
    const spec = withRedirects(
      "valid-studio",
      [
        { from: "/start", to: "/" },
        { from: "/hire", to: "/contact/" },
        { from: "/a", to: "/services#pricing" },
        { from: "/b", to: "/services?tab=1" },
        { from: "/services", to: "https://other.example/" },
      ],
      "single",
    );
    expect(redirectRules(spec)).toEqual([
      { from: "/start", to: "/" },
      { from: "/hire", to: "/#contact" },
      { from: "/a", to: "/services#pricing" },
      { from: "/b", to: "/services?tab=1" },
      { from: "/services", to: "https://other.example/" },
      { from: "/contact", to: "/#contact" },
    ]);
  });
});

describe("slashes, loops, order and duplicates", () => {
  it("a stored path with a slash matches the form without one too", () => {
    const spec = withRedirects("valid-studio", [
      { from: "/old/", to: "/services" },
    ]);
    const files = all(spec);
    expect(fileAt(files, "_redirects")).toBe("/old/ /services 301\n");
    expect(fileAt(files, ".htaccess")).toContain(
      "RewriteRule ^old/?$ /services [R=301,L,NE]",
    );
    const vercel = JSON.parse(fileAt(files, "vercel.json")) as {
      redirects: { source: string }[];
    };
    expect(vercel.redirects.map((r) => r.source)).toEqual(["/old/", "/old"]);
  });

  it("drops a rule that only adds or removes a slash (a loop on every host)", () => {
    const spec = withRedirects("valid-studio", [
      { from: "/services/", to: "/services" },
      { from: "/x", to: "/x/" },
      { from: "/old", to: "/services" },
    ]);
    expect(redirectRules(spec)).toEqual([{ from: "/old", to: "/services" }]);
  });

  it("keeps stored order; a later rule for the same path, or its slash form, is dropped", () => {
    const spec = withRedirects("valid-studio", [
      { from: "/b", to: "/services" },
      { from: "/a", to: "/contact" },
      { from: "/b/", to: "/contact" },
    ]);
    expect(redirectRules(spec)).toEqual([
      { from: "/b", to: "/services" },
      { from: "/a", to: "/contact" },
    ]);
  });

  it("redirects the home page with no slash form of its own", () => {
    const spec = withRedirects("valid-studio", [
      { from: "/", to: "https://new.example/" },
    ]);
    const files = all(spec);
    expect(fileAt(files, "_redirects")).toBe("/ https://new.example/ 301\n");
    expect(fileAt(files, ".htaccess")).toContain(
      "RewriteRule ^$ https://new.example/ [R=301,L,NE]",
    );
    const vercel = JSON.parse(fileAt(files, "vercel.json")) as {
      redirects: { source: string }[];
    };
    expect(vercel.redirects.map((r) => r.source)).toEqual(["/"]);
  });
});

describe("special characters, per format", () => {
  const spec = withRedirects("valid-studio", [
    { from: "/café", to: "/services" },
    { from: "/a%20b", to: "/contact" },
    { from: "/c:d*(e)+f", to: "/services" },
    { from: "/q?x=1", to: "/contact" },
    { from: "/p.$^|[1]", to: "https://new.example/a b/€?k=$1&p=%25" },
    { from: "/to-colon", to: "/x:y" },
  ]);
  const files = all(spec);

  it("paths are written as a browser sends them: UTF-8 percent-encoded, ? and # encoded in a source", () => {
    expect(redirectRules(spec)).toEqual([
      { from: "/caf%C3%A9", to: "/services" },
      { from: "/a%20b", to: "/contact" },
      { from: "/c:d*(e)+f", to: "/services" },
      { from: "/q%3Fx=1", to: "/contact" },
      {
        from: "/p.$%5E%7C%5B1%5D",
        to: "https://new.example/a%20b/%E2%82%AC?k=$1&p=%25",
      },
      { from: "/to-colon", to: "/x:y" },
    ]);
  });

  it("Netlify: : and * (placeholders and splats) are percent-encoded", () => {
    expect(fileAt(files, "_redirects")).toBe(
      [
        "/caf%C3%A9 /services 301",
        "/a%20b /contact 301",
        "/c%3Ad%2A(e)+f /services 301",
        "/q%3Fx=1 /contact 301",
        "/p.$%5E%7C%5B1%5D https://new.example/a%20b/%E2%82%AC?k=$1&p=%25 301",
        "/to-colon /x%3Ay 301",
        "",
      ].join("\n"),
    );
    for (const line of fileAt(files, "_redirects").trimEnd().split("\n"))
      expect(line.split(" ")).toHaveLength(3);
  });

  it("Vercel: path-to-regexp characters are escaped with a backslash", () => {
    const vercel = JSON.parse(fileAt(files, "vercel.json")) as {
      redirects: { source: string; destination: string }[];
    };
    expect(vercel.redirects.map((r) => r.source)).toEqual([
      "/caf%C3%A9",
      "/caf%C3%A9/",
      "/a%20b",
      "/a%20b/",
      "/c\\:d\\*\\(e\\)\\+f",
      "/c\\:d\\*\\(e\\)\\+f/",
      "/q%3Fx=1",
      "/q%3Fx=1/",
      "/p.$%5E%7C%5B1%5D",
      "/p.$%5E%7C%5B1%5D/",
      "/to-colon",
      "/to-colon/",
    ]);
    expect(vercel.redirects[10]!.destination).toBe("/x%3Ay");
  });

  it(".htaccess: the pattern matches the decoded path byte by byte; $ and % in a target are escaped", () => {
    const rules = fileAt(files, ".htaccess")
      .split("\n")
      .filter((l) => l.startsWith("RewriteRule"));
    expect(rules).toEqual([
      "RewriteRule ^caf\\xC3\\xA9/?$ /services [R=301,L,NE]",
      "RewriteRule ^a\\x20b/?$ /contact [R=301,L,NE]",
      "RewriteRule ^c:d\\*\\(e\\)\\+f/?$ /services [R=301,L,NE]",
      "RewriteRule ^q\\x3Fx=1/?$ /contact [R=301,L,NE]",
      "RewriteRule ^p\\.\\$\\x5E\\x7C\\x5B1\\x5D/?$ https://new.example/a\\%20b/\\%E2\\%82\\%AC?k=\\$1&p=\\%25 [R=301,L,NE]",
      "RewriteRule ^to-colon/?$ /x:y [R=301,L,NE]",
    ]);
    for (const rule of rules) expect(rule.split(" ")).toHaveLength(4);
  });

  it("the htaccess pattern, read as a regex, matches the decoded path with and without a slash", () => {
    const pattern = fileAt(files, ".htaccess")
      .split("\n")
      .find((l) => l.startsWith("RewriteRule ^caf"))!
      .split(" ")[1]!;
    // PCRE's \xHH is a byte; read the decoded path as Latin-1 bytes to match.
    const regex = new RegExp(pattern);
    const bytes = Buffer.from("café", "utf8").toString("latin1");
    expect(regex.test(bytes)).toBe(true);
    expect(regex.test(`${bytes}/`)).toBe(true);
    expect(regex.test(`${bytes}x`)).toBe(false);
  });
});

describe("every site", () => {
  it.each(sites)("%s: the same bytes every time", (_, load) => {
    expect(exportRedirectFiles(load())).toEqual(exportRedirectFiles(load()));
  });

  it.each(sites)("%s: adds none of our domains", (_, load) => {
    const spec = load();
    const input = JSON.stringify(spec);
    for (const file of all(spec))
      for (const domain of FIRST_PARTY_DOMAINS)
        if (!input.includes(domain))
          expect(file.contents, file.path).not.toContain(domain);
  });

  it.each(sites)(
    "%s: the package carries the site files after the pages, the CSV after the blog, counted in totalBytes",
    async (_, load) => {
      const spec = load();
      const pkg = await buildExportPackage(spec, {
        sectionCss,
        fetcher,
        fontFetcher: mockFontFetcher(),
      });
      const { site, data } = exportRedirectFiles(spec);
      const fonts = await fetchExportFonts(spec, mockFontFetcher());
      expect(pkg.files).toEqual(
        withFontFaces(
          [...buildStaticSite(spec, { sectionCss }), ...site],
          fonts.css,
        ),
      );
      expect(pkg.data.slice(-data.length)).toEqual(data);
      expect(pkg.totalBytes).toBe(
        packageSize(
          [...pkg.files, ...pkg.data, pkg.readme],
          [...pkg.media, ...pkg.fonts],
        ),
      );
    },
  );

  it("no page or media file is called like a redirect file", async () => {
    for (const [, load] of sites) {
      const pkg = await buildExportPackage(load(), {
        sectionCss,
        fetcher,
        fontFetcher: mockFontFetcher(),
      });
      const paths = [...pkg.files, ...pkg.media].map((f) => f.path);
      expect(new Set(paths).size).toBe(paths.length);
    }
  });
});
