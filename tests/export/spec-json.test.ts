import { describe, expect, it } from "vitest";
import { loadVariants } from "@/app/(site)/dev/site/variants";
import { exportMedia, packageSize, type MediaFetcher } from "@/export/media";
import { buildExportPackage } from "@/export/package";
import {
  exportSpecFiles,
  MEDIA_FILES_JSON_PATH,
  SPEC_JSON_PATH,
} from "@/export/spec-json";
import { readSectionCss } from "@/renderer/section-css";
import {
  CURRENT_SCHEMA_VERSION,
  FIRST_PARTY_DOMAINS,
  siteSpecSchema,
  type SiteSpec,
} from "@/spec";
import { fixtureSpec } from "../renderer/helpers";
import { mockFontFetcher } from "../helpers/font-fetcher";
import { invalidFixture, oldVersionFixture } from "../spec/fixtures";

const sectionCss = readSectionCss();
const fetcher: MediaFetcher = { fetch: async () => new Uint8Array(7) };

const sites: [string, () => SiteSpec][] = [
  ["valid-studio", () => fixtureSpec("valid-studio")],
  ["valid-restaurant", () => fixtureSpec("valid-restaurant")],
  ["variants (blog)", loadVariants],
];

const fileAt = (files: { path: string; contents: string }[], path: string) => {
  const file = files.find((f) => f.path === path);
  if (!file) throw new Error(`no ${path}`);
  return file.contents;
};

describe("exportSpecFiles: the spec as JSON in the package", () => {
  it("writes the spec and the media map under data/, apart from the site", () => {
    expect(SPEC_JSON_PATH).toBe("data/spec.json");
    expect(MEDIA_FILES_JSON_PATH).toBe("data/media-files.json");
    const files = exportSpecFiles(fixtureSpec("valid-studio"));
    expect(files.map((f) => f.path)).toEqual([
      SPEC_JSON_PATH,
      MEDIA_FILES_JSON_PATH,
    ]);
  });

  it.each(sites)(
    "%s: parses back with siteSpecSchema to an equal spec",
    (_, load) => {
      const spec = load();
      const json = fileAt(exportSpecFiles(spec), SPEC_JSON_PATH);
      const back = siteSpecSchema.parse(JSON.parse(json));
      expect(back).toEqual(spec);
      expect(back.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    },
  );

  it.each(sites)(
    "%s: pretty-printed, ends in a newline, same bytes every time",
    (_, load) => {
      const json = fileAt(exportSpecFiles(load()), SPEC_JSON_PATH);
      expect(json).toBe(`${JSON.stringify(JSON.parse(json), null, 2)}\n`);
      expect(json.startsWith('{\n  "schemaVersion": ')).toBe(true);
      expect(exportSpecFiles(load())).toEqual(exportSpecFiles(load()));
    },
  );

  it("keeps the schema's key order, not the input's", () => {
    const spec = fixtureSpec("valid-studio");
    const { schemaVersion, ...rest } = spec;
    const reordered = { ...rest, schemaVersion };
    expect(exportSpecFiles(reordered)).toEqual(exportSpecFiles(spec));
  });

  it("writes an older spec at the current schema version", () => {
    const json = fileAt(
      exportSpecFiles(oldVersionFixture("v1-studio")),
      SPEC_JSON_PATH,
    );
    const back = siteSpecSchema.parse(JSON.parse(json));
    expect(back.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it("refuses an invalid spec", () => {
    expect(() => exportSpecFiles(invalidFixture("bad-variant"))).toThrow();
  });

  it.each(sites)("%s: adds none of our domains", (_, load) => {
    const spec = load();
    const input = JSON.stringify(spec);
    for (const file of exportSpecFiles(spec))
      for (const domain of FIRST_PARTY_DOMAINS)
        if (!input.includes(domain))
          expect(file.contents, file.path).not.toContain(domain);
  });

  it.each(sites)(
    "%s: maps each packaged media file to its library item and stored address",
    (_, load) => {
      const spec = load();
      const map = JSON.parse(
        fileAt(exportSpecFiles(spec), MEDIA_FILES_JSON_PATH),
      ) as unknown;
      expect(map).toEqual(
        exportMedia(spec).map(({ mediaId, source, path }) => ({
          mediaId,
          source,
          path,
        })),
      );
    },
  );
});

describe("buildExportPackage with the spec", () => {
  it.each(sites)(
    "%s: carries the data files and counts them in totalBytes",
    async (_, load) => {
      const spec = load();
      const pkg = await buildExportPackage(spec, {
        sectionCss,
        fetcher,
        fontFetcher: mockFontFetcher(),
      });
      // The spec files come first; the blog's follow them (P9.4, blog.test.ts).
      expect(pkg.data.slice(0, 2)).toEqual(exportSpecFiles(spec));
      expect(pkg.files.map((f) => f.path)).not.toContain(SPEC_JSON_PATH);
      expect(pkg.totalBytes).toBe(
        packageSize(
          [...pkg.files, ...pkg.data, pkg.readme],
          [...pkg.media, ...pkg.fonts],
        ),
      );
      expect(pkg.totalBytes).toBeGreaterThan(packageSize(pkg.files, pkg.media));
    },
  );
});
