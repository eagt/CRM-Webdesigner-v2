import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildExportPackage } from "@/export/package";
import { ExportFontsError } from "@/export/fonts";
import { siteSpecSchema } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";
import { mockFontFetcher } from "../helpers/font-fetcher";

const path =
  "org/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/font.woff2";
const url = `https://storage.example.invalid/storage/v1/object/public/media/${path}`;
const bytes = new Uint8Array(
  readFileSync("tests/fixtures/fonts/test-font.woff2"),
);
const spec = () => {
  const raw = structuredClone(fixtureSpec("valid-small"));
  raw.design.tokens.fonts.heading = {
    family: "My Face",
    source: "upload",
    file: { path, url, licenceNote: "Licensed for web and export" },
  };
  return siteSpecSchema.parse(raw);
};

describe("exporting an uploaded font", () => {
  it("includes the bytes, licence note and a local font-face rule", async () => {
    const sources: string[] = [];
    const pkg = await buildExportPackage(spec(), {
      sectionCss: [],
      fontFetcher: mockFontFetcher(),
      fetcher: {
        fetch: async (source) => {
          sources.push(source);
          return bytes;
        },
      },
    });
    expect(sources).toContain(`/storage/v1/object/public/media/${path}`);
    expect(sources).not.toContain(url);
    const font = pkg.fonts.find(
      (f) => f.path.endsWith(".woff2") && f.path.includes("my-face"),
    );
    expect(font?.bytes).toEqual(bytes);
    expect(pkg.files.find((f) => f.path === "site.css")?.contents).toContain(
      `url("${font?.path}")`,
    );
    expect(pkg.readme.contents).toContain("Licensed for web and export");
    expect(
      pkg.fonts.some((f) =>
        new TextDecoder()
          .decode(f.bytes)
          .includes("Licensed for web and export"),
      ),
    ).toBe(true);
  });
  it.each([
    ["a file stored before X.3c", path, "22222222-2222-4222-8222-222222222222"],
    [
      "a file stored under its company",
      "org/11111111-1111-4111-8111-111111111111/company/33333333-3333-4333-8333-333333333333/44444444-4444-4444-8444-444444444444/font.woff2",
      "44444444-4444-4444-8444-444444444444",
    ],
  ])("names the folder of %s by the file's own id", async (_l, at, id) => {
    const raw = structuredClone(fixtureSpec("valid-small"));
    raw.design.tokens.fonts.heading = {
      family: "My Face",
      source: "upload",
      file: {
        path: at,
        url: `https://storage.example.invalid/storage/v1/object/public/media/${at}`,
        licenceNote: "Licensed",
      },
    };
    const pkg = await buildExportPackage(siteSpecSchema.parse(raw), {
      sectionCss: [],
      fontFetcher: mockFontFetcher(),
      fetcher: { fetch: async () => bytes },
    });
    expect(pkg.fonts.map((f) => f.path)).toContain(
      `fonts/uploads/my-face-${id}/font.woff2`,
    );
  });
  it("fails rather than shipping a corrupt uploaded font", async () => {
    await expect(
      buildExportPackage(spec(), {
        sectionCss: [],
        fontFetcher: mockFontFetcher(),
        fetcher: { fetch: async () => new Uint8Array(100) },
      }),
    ).rejects.toBeInstanceOf(ExportFontsError);
  });
});
