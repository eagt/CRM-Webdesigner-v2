import { describe, expect, it } from "vitest";
import {
  ExportFontsError,
  exportFontFamilies,
  fetchExportFonts,
  fontFaceCss,
  parseFontFaces,
  withFontFaces,
} from "@/export/fonts";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";
import { mockFontCss, mockFontFetcher, oflText } from "../helpers/font-fetcher";

const withFonts = (
  heading: SiteSpec["design"]["tokens"]["fonts"]["heading"],
  body: SiteSpec["design"]["tokens"]["fonts"]["body"],
  edit: (raw: SiteSpec) => void = () => undefined,
): SiteSpec => {
  const raw = structuredClone(fixtureSpec("valid-studio"));
  raw.design.tokens.fonts = { heading, body };
  edit(raw);
  return siteSpecSchema.parse(raw);
};

const google = (family: string) => ({ family, source: "google" as const });

describe("exportFontFamilies", () => {
  it("lists the curated Google families a site uses once, in order", () => {
    const spec = withFonts(google("Playfair Display"), google("Inter"));
    expect(exportFontFamilies(spec)).toEqual(["Playfair Display", "Inter"]);
    expect(
      exportFontFamilies(withFonts(google("Inter"), google("Inter"))),
    ).toEqual(["Inter"]);
  });

  it("leaves out uploads and families outside the curated list", () => {
    const spec = withFonts(
      { family: "My Brand Face", source: "upload" },
      google("Not On The List"),
    );
    expect(exportFontFamilies(spec)).toEqual([]);
  });

  it("includes a font a single section chooses", () => {
    const spec = withFonts(google("Inter"), google("Inter"), (raw) => {
      const section = raw.pages[0]!.sections[0]!;
      section.visible = true;
      section.style = { headingFont: google("Lora") };
    });
    expect(exportFontFamilies(spec)).toEqual(["Inter", "Lora"]);
  });
});

describe("parseFontFaces", () => {
  it("reads weight, style, range, subset and the file from Google's CSS", () => {
    const faces = parseFontFaces(
      mockFontCss(
        "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap",
      ),
    );
    expect(faces).toHaveLength(4);
    expect(faces[0]).toEqual({
      subset: "latin-ext",
      style: "normal",
      weight: "400",
      unicodeRange: "U+0100-02BA, U+02BD-02C5",
      url: "https://fonts.gstatic.com/s/inter/v1/inter-latin-ext-400.woff2",
    });
  });

  it("refuses a file that is not on fonts.gstatic.com over https", () => {
    for (const url of [
      "https://evil.example/a.woff2",
      "http://fonts.gstatic.com/a.woff2",
      "https://fonts.gstatic.com.evil.example/a.woff2",
      "https://user@fonts.gstatic.com/a.woff2",
    ]) {
      expect(() =>
        parseFontFaces(
          `@font-face { font-family: 'Inter'; font-style: normal; font-weight: 400; src: url(${url}) format('woff2'); }`,
        ),
      ).toThrow(ExportFontsError);
    }
  });

  it("refuses anything that could carry more CSS into the stylesheet", () => {
    const bad = [
      "font-weight: 400; } body { background: red",
      "font-weight: bold",
      "font-style: oblique",
      "unicode-range: U+0000; color: red",
    ];
    for (const decl of bad) {
      expect(() =>
        parseFontFaces(
          `@font-face { font-family: 'Inter'; font-style: normal; font-weight: 400; ${decl}; src: url(https://fonts.gstatic.com/a.woff2) format('woff2'); }`,
        ),
      ).toThrow(ExportFontsError);
    }
  });

  it("refuses a reply with no font, or a font that is not woff2", () => {
    expect(() => parseFontFaces("<html>nope</html>")).toThrow(ExportFontsError);
    expect(() =>
      parseFontFaces(
        "@font-face { font-family: 'Inter'; font-style: normal; font-weight: 400; src: url(https://fonts.gstatic.com/a.ttf) format('truetype'); }",
      ),
    ).toThrow(ExportFontsError);
  });

  it("accepts a weight range of a variable font", () => {
    const [face] = parseFontFaces(
      "@font-face { font-family: 'Inter'; font-style: normal; font-weight: 100 900; src: url(https://fonts.gstatic.com/a.woff2) format('woff2'); }",
    );
    expect(face?.weight).toBe("100 900");
  });
});

describe("fetchExportFonts", () => {
  it("fetches each family's files and licence and writes relative @font-face rules", async () => {
    const fetcher = mockFontFetcher();
    const spec = withFonts(google("Playfair Display"), google("Inter"));
    const out = await fetchExportFonts(spec, fetcher);

    expect(out.families).toEqual(["Playfair Display", "Inter"]);
    const paths = out.files.map((f) => f.path);
    expect(paths).toContain("fonts/inter/OFL.txt");
    expect(paths).toContain("fonts/inter/inter-latin-400-normal.woff2");
    expect(paths).toContain(
      "fonts/playfair-display/playfair-display-latin-ext-700-normal.woff2",
    );
    expect(new Set(paths).size).toBe(paths.length);
    // 2 families x 2 weights x 2 subsets of files, plus 2 licences.
    expect(out.files).toHaveLength(2 * 2 * 2 + 2);

    // The CSS names only relative files: no address at all.
    expect(out.css).toContain(
      'src:url("fonts/inter/inter-latin-400-normal.woff2") format("woff2")',
    );
    expect(out.css).toContain('font-family:"Playfair Display"');
    expect(out.css).toContain("font-display:swap");
    expect(out.css).toContain("unicode-range:U+0000-00FF, U+0131, U+0152-0153");
    expect(out.css).not.toMatch(/https?:|\/\/|googleapis|gstatic/);
    // Every file the CSS names is in the package.
    for (const [, path] of out.css.matchAll(/url\("([^"]+)"\)/g))
      expect(paths).toContain(path);
  });

  it("ships the licence text with the family's copyright notice", async () => {
    const out = await fetchExportFonts(
      withFonts(google("Inter"), google("Inter")),
      mockFontFetcher(),
    );
    const ofl = out.files.find((f) => f.path === "fonts/inter/OFL.txt")!;
    expect(new TextDecoder().decode(ofl.bytes)).toBe(oflText("Inter"));
  });

  it("asks only for the curated address, one request per family, and no more than once", async () => {
    const fetcher = mockFontFetcher();
    await fetchExportFonts(
      withFonts(google("Inter"), google("Inter")),
      fetcher,
    );
    expect(fetcher.calls.css).toEqual([
      "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap",
    ]);
    expect(fetcher.calls.licence).toEqual(["Inter"]);
    expect(new Set(fetcher.calls.file).size).toBe(fetcher.calls.file.length);
  });

  it("writes a file two weights share (a variable font) once", async () => {
    const fetcher = mockFontFetcher({ sameFilePerWeight: true });
    const out = await fetchExportFonts(
      withFonts(google("Inter"), google("Inter")),
      fetcher,
    );
    const fonts = out.files.filter((f) => f.path.endsWith(".woff2"));
    expect(fonts).toHaveLength(2); // latin-ext and latin
    expect(fetcher.calls.file).toHaveLength(2);
    // Both weights still have a rule, pointing at the same file.
    expect(out.css.match(/font-weight:400/g)).toHaveLength(2);
    expect(out.css.match(/font-weight:700/g)).toHaveLength(2);
  });

  it("asks for nothing when no curated Google font is used", async () => {
    const fetcher = mockFontFetcher();
    const out = await fetchExportFonts(
      withFonts({ family: "My Face", source: "upload" }, google("Unlisted")),
      fetcher,
    );
    expect(out).toEqual({ css: "", files: [], families: [] });
    expect(fetcher.calls).toEqual({ css: [], file: [], licence: [] });
  });

  it("is deterministic", async () => {
    const spec = withFonts(google("Lora"), google("Inter"));
    const a = await fetchExportFonts(spec, mockFontFetcher());
    const b = await fetchExportFonts(spec, mockFontFetcher());
    expect(a.css).toBe(b.css);
    expect(a.files.map((f) => f.path)).toEqual(b.files.map((f) => f.path));
  });

  it.each(["css", "file", "licence"] as const)(
    "fails the export with the family named when the %s cannot be fetched",
    async (step) => {
      const run = fetchExportFonts(
        withFonts(google("Lora"), google("Lora")),
        mockFontFetcher({ failOn: step }),
      );
      await expect(run).rejects.toBeInstanceOf(ExportFontsError);
      await expect(run).rejects.toThrow(/Lora/);
      await expect(run).rejects.toThrow(/down/);
    },
  );

  it("fails when a file is not a woff2, or the licence is not the OFL", async () => {
    const notWoff: Parameters<typeof fetchExportFonts>[1] = {
      ...mockFontFetcher(),
      file: async () => new TextEncoder().encode("<html>error</html>"),
    };
    await expect(
      fetchExportFonts(withFonts(google("Lora"), google("Lora")), notWoff),
    ).rejects.toThrow(/woff2/);
    const notOfl: Parameters<typeof fetchExportFonts>[1] = {
      ...mockFontFetcher(),
      licence: async () => "<html>404</html>",
    };
    await expect(
      fetchExportFonts(withFonts(google("Lora"), google("Lora")), notOfl),
    ).rejects.toThrow(/licence/);
  });
});

describe("fontFaceCss and withFontFaces", () => {
  it("puts the rules before the site's own CSS and leaves other files alone", () => {
    const files = [
      { path: "site.css", contents: "body{}" },
      { path: "index.html", contents: "<html></html>" },
    ];
    const out = withFontFaces(files, "@font-face{}");
    expect(out[0]).toEqual({
      path: "site.css",
      contents: "@font-face{}\nbody{}",
    });
    expect(out[1]).toBe(files[1]);
    expect(withFontFaces(files, "")).toBe(files);
  });

  it("writes one rule per face", () => {
    expect(
      fontFaceCss("Inter", [
        {
          subset: "latin",
          style: "normal",
          weight: "400",
          unicodeRange: undefined,
          url: "fonts/inter/a.woff2",
        },
      ]),
    ).toBe(
      '@font-face{font-family:"Inter";font-style:normal;font-weight:400;font-display:swap;src:url("fonts/inter/a.woff2") format("woff2")}',
    );
  });
});
