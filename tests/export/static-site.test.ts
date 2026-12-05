import { posix } from "node:path";
import { ZodError } from "zod";
import { describe, expect, it } from "vitest";
import { loadVariants } from "@/app/(site)/dev/site/variants";
import { exportMedia } from "@/export/media";
import {
  buildStaticSite,
  STYLESHEET_PATH,
  type ExportFile,
} from "@/export/static-site";
import {
  ONE_PAGE_SCRIPT,
  pageFilePath,
  pageSlugs,
  siteCss,
  siteSlugs,
} from "@/renderer";
import { readSectionCss } from "@/renderer/section-css";
import {
  FIRST_PARTY_DOMAINS,
  FIRST_PARTY_HOST_PATTERNS,
  siteSpecSchema,
  type SiteSpec,
} from "@/spec";
import { fixtureSpec } from "../renderer/helpers";
import { invalidFixture } from "../spec/fixtures";

const sectionCss = readSectionCss();
const build = (spec: unknown): ExportFile[] =>
  buildStaticSite(spec, { sectionCss });
const paths = (files: ExportFile[]): string[] => files.map((f) => f.path);
const pagesOf = (files: ExportFile[]): ExportFile[] =>
  files.filter((f) => f.path.endsWith(".html"));

const onePage = (name: string): SiteSpec => {
  const raw = structuredClone(fixtureSpec(name));
  raw.meta.layout = "single";
  return siteSpecSchema.parse(raw);
};

const sites: [string, () => SiteSpec][] = [
  ["valid-studio", () => fixtureSpec("valid-studio")],
  ["valid-restaurant", () => fixtureSpec("valid-restaurant")],
  ["variants (blog with list, category and post pages)", loadVariants],
  ["valid-studio as a one-page site", () => onePage("valid-studio")],
  ["valid-restaurant as a one-page site", () => onePage("valid-restaurant")],
];

/** Every address in an attribute of the page: links, pictures, forms. */
const urlsIn = (html: string): string[] =>
  [...html.matchAll(/\b(?:href|src|action|poster|srcset|data)="([^"]*)"/gi)]
    .flatMap((m) =>
      m[1]
        .replaceAll("&amp;", "&")
        .split(",")
        .map((part) => part.trim().split(/\s+/)[0] ?? ""),
    )
    .filter((url) => url !== "");

/** The file a relative address opens from `from`: a folder means its `index.html`. */
const fileFor = (from: string, url: string): string => {
  const path = url.replace(/[?#].*$/, "");
  if (path === "") return from;
  const joined = posix.normalize(posix.join(posix.dirname(from), path));
  return path.endsWith("/") || joined === "."
    ? posix.join(joined, "index.html")
    : joined;
};

const isOurs = (host: string): boolean =>
  FIRST_PARTY_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`)) ||
  FIRST_PARTY_HOST_PATTERNS.some((p) => p.test(host));

describe("buildStaticSite: the files of a site", () => {
  it("writes the stylesheet, then each page as the index.html of its folder", () => {
    expect(paths(build(fixtureSpec("valid-studio")))).toEqual([
      STYLESHEET_PATH,
      "index.html",
      "services/index.html",
      "contact/index.html",
    ]);
  });

  it("writes nested slugs as nested folders (a post under a nested blog page)", () => {
    expect(paths(build(fixtureSpec("valid-restaurant")))).toEqual([
      STYLESHEET_PATH,
      "index.html",
      "menu/index.html",
      "visit/find-us/index.html",
      "visit/find-us/summer-menu/index.html",
      "visit/find-us/new-oven/index.html",
    ]);
  });

  it("writes every page of the blog: later list pages, category pages and posts", () => {
    const spec = loadVariants();
    const written = new Set(paths(build(spec)));
    const slugs = siteSlugs(spec);
    expect(slugs.some((s) => /\/page\/2$/.test(s))).toBe(true);
    expect(slugs.some((s) => s.includes("/category/"))).toBe(true);
    for (const slug of slugs) expect(written).toContain(pageFilePath(slug));
    expect(written.size).toBe(slugs.length + 1);
  });

  it("writes the stylesheet once: the site's siteCss, with no page carrying its own", () => {
    const spec = fixtureSpec("valid-restaurant");
    const files = build(spec);
    const css = files.filter((f) => f.path === STYLESHEET_PATH);
    expect(css).toHaveLength(1);
    expect(css[0]?.contents).toBe(siteCss(spec.design.tokens, sectionCss));
    for (const page of pagesOf(files)) {
      expect(page.contents.startsWith("<!DOCTYPE html>")).toBe(true);
      expect(page.contents).not.toMatch(/<style[\s>]/);
    }
  });

  it("is deterministic: the same spec gives the same files", () => {
    const spec = loadVariants();
    expect(build(spec)).toEqual(build(structuredClone(spec)));
  });

  it("parses the spec first: an invalid one throws a ZodError", () => {
    expect(() => build(invalidFixture("bad-variant"))).toThrow(ZodError);
  });
});

describe("buildStaticSite: one-page sites", () => {
  it("writes only index.html for the pages, with the one-page script", () => {
    const files = build(onePage("valid-studio"));
    expect(paths(files)).toEqual([STYLESHEET_PATH, "index.html"]);
    expect(files[1]?.contents).toContain(ONE_PAGE_SCRIPT);
  });

  it("still writes the blog's own pages, which are not groups of the one page", () => {
    const spec = onePage("valid-restaurant");
    const written = paths(build(spec));
    for (const slug of pageSlugs(spec).filter((s) => s !== ""))
      expect(written).not.toContain(pageFilePath(slug));
    expect(written).toContain("visit/find-us/summer-menu/index.html");
    expect(written).toContain("visit/find-us/new-oven/index.html");
  });
});

describe.each(sites)("buildStaticSite: %s", (_name, load) => {
  const spec = load();
  const files = build(spec);
  const media = exportMedia(spec);
  // The media files are written beside the pages (P9.2).
  const written = new Set([...paths(files), ...media.map((m) => m.path)]);
  const mediaPaths = new Set(media.map((m) => m.path));

  it("links each page to the stylesheet with a path that resolves from its folder", () => {
    for (const page of pagesOf(files)) {
      const hrefs = [
        ...page.contents.matchAll(/<link rel="stylesheet" href="([^"]*)"/g),
      ].map((m) => m[1] ?? "");
      expect(hrefs, page.path).toHaveLength(1);
      expect(fileFor(page.path, hrefs[0] ?? ""), page.path).toBe(
        STYLESHEET_PATH,
      );
    }
  });

  it("writes every link between pages as a relative path to a written file", () => {
    for (const page of pagesOf(files)) {
      for (const url of urlsIn(page.contents)) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("#")) continue;
        expect(url, page.path).not.toMatch(/^\//);
        expect(written, `${page.path}: ${url}`).toContain(
          fileFor(page.path, url),
        );
      }
    }
  });

  it("writes no root path anywhere: every page works from any folder", () => {
    for (const page of pagesOf(files))
      for (const url of urlsIn(page.contents))
        expect(url, page.path).not.toMatch(/^\/(?!\/)/);
  });

  it("points every picture, video, poster, track and icon at a copied media file", () => {
    for (const page of pagesOf(files)) {
      const html = page.contents;
      const addresses = [
        ...[...html.matchAll(/<img\b[^>]*>/g)].flatMap((m) => urlsIn(m[0])),
        ...[...html.matchAll(/<(?:video|source|track)\b[^>]*>/g)].flatMap((m) =>
          urlsIn(m[0]),
        ),
        ...[...html.matchAll(/<link rel="icon"[^>]*>/g)].flatMap((m) =>
          urlsIn(m[0]),
        ),
      ];
      for (const url of addresses) {
        // A video the client hosts elsewhere stays a link (P9.2).
        if (/^https:\/\//.test(url)) {
          expect(
            spec.mediaLibrary.some(
              (m) =>
                m.kind === "video" &&
                m.source.type === "url" &&
                m.source.url === url,
            ),
            `${page.path}: ${url}`,
          ).toBe(true);
          continue;
        }
        expect(mediaPaths, `${page.path}: ${url}`).toContain(
          fileFor(page.path, url),
        );
      }
    }
  });

  it("gives the social image as the copied file, on the site's domain when it has one", () => {
    for (const page of pagesOf(files)) {
      for (const [, url = ""] of page.contents.matchAll(
        /<meta property="og:image" content="([^"]*)"/g,
      )) {
        const file = spec.meta.domain
          ? url.replace(`https://${spec.meta.domain}/`, "")
          : fileFor(page.path, url);
        expect(mediaPaths, `${page.path}: ${url}`).toContain(file);
      }
    }
  });

  it("points at none of our domains and loads no Google font", () => {
    for (const file of files) {
      expect(file.contents, file.path).not.toMatch(
        /fonts\.googleapis\.com|fonts\.gstatic\.com/,
      );
      for (const domain of FIRST_PARTY_DOMAINS)
        expect(file.contents, file.path).not.toContain(domain);
      for (const url of file.path.endsWith(".html")
        ? urlsIn(file.contents)
        : []) {
        if (!/^https?:\/\//.test(url)) continue;
        expect(isOurs(new URL(url).hostname), url).toBe(false);
      }
    }
  });
});
