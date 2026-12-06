import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { loadVariants } from "@/app/(site)/dev/site/variants";
import { DATA_FOLDER } from "@/export/spec-json";
import type { MediaFetcher } from "@/export/media";
import { buildExportPackage } from "@/export/package";
import { README_PATH, SITE_FOLDER } from "@/export/readme";
import { exportEntries, exportZip, zipFileName } from "@/export/zip";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureSpec } from "../renderer/helpers";
import { mockFontFetcher } from "../helpers/font-fetcher";

const sectionCss = readSectionCss();
const fetcher: MediaFetcher = {
  fetch: async (source) => new TextEncoder().encode(`bytes of ${source}`),
};
const build = (spec: unknown) =>
  buildExportPackage(spec, {
    sectionCss,
    fetcher,
    fontFetcher: mockFontFetcher(),
  });

const sites: [string, () => unknown][] = [
  ["valid-studio", () => fixtureSpec("valid-studio")],
  ["valid-restaurant", () => fixtureSpec("valid-restaurant")],
  ["variants (blog)", loadVariants],
];

describe.each(sites)("the zip of %s", (_name, load) => {
  it("puts site and media under site/, data and README at the root", async () => {
    const pkg = await build(load());
    const paths = exportEntries(pkg).map((e) => e.path);
    expect(paths[0]).toBe(README_PATH);
    for (const f of [...pkg.files, ...pkg.media, ...pkg.fonts]) {
      expect(paths).toContain(`${SITE_FOLDER}/${f.path}`);
    }
    for (const f of pkg.data) expect(paths).toContain(f.path);
    expect(paths).toHaveLength(
      1 +
        pkg.files.length +
        pkg.media.length +
        pkg.fonts.length +
        pkg.data.length,
    );
    // The spec never sits inside the folder a client uploads.
    for (const p of paths) {
      if (p.startsWith(`${SITE_FOLDER}/`)) {
        expect(p.startsWith(`${SITE_FOLDER}/${DATA_FOLDER}/`)).toBe(false);
        expect(p).not.toMatch(/spec\.json$/);
      } else {
        expect(p === README_PATH || p.startsWith(`${DATA_FOLDER}/`)).toBe(true);
      }
    }
  });

  it("names the entries by literal path, not by the constants under test", async () => {
    const pkg = await build(load());
    const paths = exportEntries(pkg).map((e) => e.path);
    expect(paths[0]).toBe("README.md");
    expect(paths.some((p) => /^site\/.+\.html$/.test(p))).toBe(true);
    expect(paths).toContain("site/site.css");
    expect(paths).toContain("data/spec.json");
    expect(paths).toContain("data/media-files.json");
    expect(paths.every((p) => !p.startsWith("sitesite"))).toBe(true);
    expect(
      paths.filter((p) => !p.startsWith("site/") && !p.startsWith("data/")),
    ).toEqual(["README.md"]);
  });

  it("reads back to the same bytes", async () => {
    const pkg = await build(load());
    const out = unzipSync(exportZip(pkg));
    const enc = new TextEncoder();
    expect(Object.keys(out)).toEqual(exportEntries(pkg).map((e) => e.path));
    expect(out[README_PATH]).toEqual(enc.encode(pkg.readme.contents));
    for (const f of pkg.files) {
      expect(out[`${SITE_FOLDER}/${f.path}`]).toEqual(enc.encode(f.contents));
    }
    for (const m of pkg.media) {
      expect(out[`${SITE_FOLDER}/${m.path}`]).toEqual(m.bytes);
    }
    for (const f of pkg.data) {
      expect(out[f.path]).toEqual(enc.encode(f.contents));
    }
  });

  it("is the same bytes every time", async () => {
    const a = exportZip(await build(load()));
    const b = exportZip(await build(load()));
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it("has no entry that climbs, is absolute or repeats", async () => {
    const paths = exportEntries(await build(load())).map((e) => e.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) {
      expect(p.startsWith("/")).toBe(false);
      expect(p.split("/")).not.toContain("..");
      expect(p.includes("\\")).toBe(false);
    }
  });
});

describe("exportEntries", () => {
  it("refuses a path that would leave its folder", async () => {
    const pkg = await build(fixtureSpec("valid-studio"));
    pkg.files.push({ path: "../evil.html", contents: "x" });
    expect(() => exportEntries(pkg)).toThrow(/path/i);
    const pkg2 = await build(fixtureSpec("valid-studio"));
    pkg2.media.push({ path: "/abs.png", bytes: new Uint8Array(1) });
    expect(() => exportEntries(pkg2)).toThrow(/path/i);
  });

  it("refuses two entries with one path", async () => {
    const pkg = await build(fixtureSpec("valid-studio"));
    pkg.data.push({ ...pkg.data[0] });
    expect(() => exportEntries(pkg)).toThrow(/twice|repeat|duplicate/i);
  });
});

describe("zipFileName", () => {
  it("is a safe file name from the site name", () => {
    expect(zipFileName("Joe's Pizza & Pasta!")).toBe("joe-s-pizza-pasta.zip");
    expect(zipFileName("../../etc/passwd")).toBe("etc-passwd.zip");
    expect(zipFileName("   ")).toBe("site-export.zip");
    expect(zipFileName("Café Ünï")).toBe("cafe-uni.zip");
    expect(zipFileName("a".repeat(200)).length).toBeLessThanOrEqual(64);
  });
});
