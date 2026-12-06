import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { ExportFontsError } from "@/export/fonts";
import type { MediaFetcher } from "@/export/media";
import { buildExportPackage } from "@/export/package";
import { SITE_FOLDER } from "@/export/readme";
import { exportEntries, exportZip } from "@/export/zip";
import { readSectionCss } from "@/renderer/section-css";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";
import { mockFontFetcher } from "../helpers/font-fetcher";

// P9.10: the fonts in the export package, the stylesheet, the zip and the
// failure. No network: the fetchers are mocks.

const sectionCss = readSectionCss();
const fetcher: MediaFetcher = { fetch: async () => new Uint8Array(4) };

const build = (spec: unknown, fontFetcher = mockFontFetcher()) =>
  buildExportPackage(spec, { sectionCss, fetcher, fontFetcher });

const edited = (name: string, edit: (raw: SiteSpec) => void): SiteSpec => {
  const raw = structuredClone(fixtureSpec(name));
  edit(raw);
  return siteSpecSchema.parse(raw);
};

describe("the fonts of the export package", () => {
  it("holds the files and licences of the families the studio uses, under fonts/", async () => {
    const pkg = await build(fixtureSpec("valid-studio"));
    const paths = pkg.fonts.map((f) => f.path);
    expect(paths).toContain("fonts/space-grotesk/OFL.txt");
    expect(paths).toContain("fonts/inter/OFL.txt");
    expect(paths.every((p) => p.startsWith("fonts/"))).toBe(true);
    expect(paths.filter((p) => p.endsWith(".woff2")).length).toBeGreaterThan(0);
  });

  it("writes the rules at the front of site.css, with relative files only", async () => {
    const pkg = await build(fixtureSpec("valid-studio"));
    const css = pkg.files.find((f) => f.path === "site.css")!.contents;
    expect(css.startsWith("@font-face{")).toBe(true);
    expect(css).toMatch(/--font-heading:\s*"Space Grotesk"/);
    for (const [, path] of css.matchAll(/url\("(fonts\/[^"]+)"\)/g))
      expect(pkg.fonts.map((f) => f.path)).toContain(path);
    // No page or stylesheet names Google.
    for (const f of pkg.files)
      expect(f.contents).not.toMatch(/googleapis|gstatic|google\.com\/fonts/);
  });

  it("counts the font files in the package's size", async () => {
    const pkg = await build(fixtureSpec("valid-studio"));
    const fontBytes = pkg.fonts.reduce((n, f) => n + f.bytes.byteLength, 0);
    expect(fontBytes).toBeGreaterThan(0);
    expect(pkg.totalBytes).toBeGreaterThanOrEqual(fontBytes);
    const without = await build(
      edited("valid-studio", (raw) => {
        raw.design.tokens.fonts = {
          heading: { family: "Own Face", source: "upload" },
          body: { family: "Own Face", source: "upload" },
        };
      }),
    );
    expect(without.fonts).toEqual([]);
    expect(pkg.totalBytes - without.totalBytes).toBeGreaterThanOrEqual(
      fontBytes,
    );
  });

  it("puts the fonts in the zip's site folder, never only in data/", async () => {
    const pkg = await build(fixtureSpec("valid-studio"));
    const entries = exportEntries(pkg).map((e) => e.path);
    for (const f of pkg.fonts) {
      expect(entries).toContain(`${SITE_FOLDER}/${f.path}`);
      expect(entries).not.toContain(`data/${f.path}`);
    }
    const unzipped = unzipSync(exportZip(pkg));
    const ofl = unzipped[`${SITE_FOLDER}/fonts/inter/OFL.txt`]!;
    expect(new TextDecoder().decode(ofl)).toMatch(/Copyright .*Inter/);
  });

  it("fetches nothing for a site with no listed Google font", async () => {
    const fonts = mockFontFetcher();
    const pkg = await build(
      edited("valid-studio", (raw) => {
        raw.design.tokens.fonts = {
          heading: { family: "Comic Neue", source: "google" },
          body: { family: "Own Face", source: "upload" },
        };
      }),
      fonts,
    );
    expect(pkg.fonts).toEqual([]);
    expect(fonts.calls).toEqual({ css: [], file: [], licence: [] });
    const css = pkg.files.find((f) => f.path === "site.css")!.contents;
    expect(css).not.toContain("@font-face");
  });

  it("fails the export, naming the family, when a font cannot be fetched", async () => {
    const run = build(
      fixtureSpec("valid-studio"),
      mockFontFetcher({ failOn: "file" }),
    );
    await expect(run).rejects.toBeInstanceOf(ExportFontsError);
    await expect(run).rejects.toThrow(/Space Grotesk|Inter/);
  });
});
