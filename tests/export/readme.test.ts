import { describe, expect, it } from "vitest";
import { loadVariants } from "@/app/(site)/dev/site/variants";
import { formsReadmeText } from "@/export/forms";
import { packageSize, usedMediaIds, type MediaFetcher } from "@/export/media";
import { buildExportPackage, type ExportPackage } from "@/export/package";
import { exportReadme, README_PATH, SITE_FOLDER } from "@/export/readme";
import {
  HTACCESS_PATH,
  NETLIFY_REDIRECTS_PATH,
  REDIRECTS_CSV_PATH,
  VERCEL_JSON_PATH,
} from "@/export/redirects";
import { readSectionCss } from "@/renderer/section-css";
import { FIRST_PARTY_DOMAINS, siteSpecSchema, type SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";
import { mockFontFetcher } from "../helpers/font-fetcher";
import { invalidFixture } from "../spec/fixtures";

const sectionCss = readSectionCss();
const fetcher: MediaFetcher = { fetch: async () => new Uint8Array(5) };

const edited = (name: string, edit: (raw: SiteSpec) => void): SiteSpec => {
  const raw = structuredClone(fixtureSpec(name));
  edit(raw);
  return siteSpecSchema.parse(raw);
};

const onePage = (name: string) =>
  edited(name, (raw) => {
    raw.meta.layout = "single";
  });

/** The studio with no forms, no redirects and no blog posts (it has none). */
const bare = () =>
  edited("valid-studio", (raw) => {
    raw.redirects = [];
    raw.pages = raw.pages.map((p) => ({
      ...p,
      sections: p.sections.filter((s) => s.type !== "contact"),
    }));
  });

const sites: [string, () => SiteSpec][] = [
  ["valid-studio", () => fixtureSpec("valid-studio")],
  ["valid-restaurant", () => fixtureSpec("valid-restaurant")],
  ["variants (blog)", loadVariants],
  ["one-page studio", () => onePage("valid-studio")],
  ["one-page restaurant", () => onePage("valid-restaurant")],
  ["bare studio", bare],
];

const pack = (spec: SiteSpec) =>
  buildExportPackage(spec, {
    sectionCss,
    fetcher,
    fontFetcher: mockFontFetcher(),
  });

/** The text of a `## ` section, up to the next `## ` heading (not `###`). */
const section = (readme: string, heading: string): string | undefined => {
  const start = readme.indexOf(`\n## ${heading}\n`);
  if (start === -1) return undefined;
  const rest = readme.slice(start + 1);
  const next = rest.indexOf("\n## ", 3);
  return next === -1 ? rest : rest.slice(0, next + 1);
};

const HOST_FILES = [NETLIFY_REDIRECTS_PATH, VERCEL_JSON_PATH, HTACCESS_PATH];

describe("exportReadme: the package's README", () => {
  it("sits at the package root as Markdown, beside the site and data folders", async () => {
    const pkg = await pack(fixtureSpec("valid-studio"));
    expect(README_PATH).toBe("README.md");
    expect(SITE_FOLDER).toBe("site");
    expect(pkg.readme.path).toBe(README_PATH);
    expect(pkg.readme.contents.startsWith("# Studio North")).toBe(true);
    expect(pkg.readme.contents.endsWith("\n")).toBe(true);
    expect(pkg.readme.contents).not.toMatch(/\n{3,}/);
  });

  it.each(sites)(
    "%s: always has the package, hosting, domain, forms, fonts and media sections",
    async (_, load) => {
      const readme = (await pack(load())).readme.contents;
      for (const heading of [
        "What is in this package",
        "Putting the site online",
        "Moving the domain",
        "Forms",
        "Fonts",
        "Media and licences",
      ])
        expect(section(readme, heading), heading).toBeDefined();
    },
  );

  it.each(sites)(
    "%s: the forms section is formsReadmeText of the package's forms",
    async (_, load) => {
      const pkg = await pack(load());
      expect(pkg.readme.contents).toContain(`\n${formsReadmeText(pkg.forms)}`);
    },
  );

  it.each(sites)(
    "%s: names the redirect files the package writes, and only those",
    async (_, load) => {
      const pkg = await pack(load());
      const readme = pkg.readme.contents;
      const written = new Set([
        ...pkg.files.map((f) => f.path),
        ...pkg.data.map((f) => f.path),
      ]);
      const redirects = section(readme, "Redirects");
      expect(redirects !== undefined).toBe(written.has(REDIRECTS_CSV_PATH));
      for (const file of HOST_FILES) {
        const named = readme.includes(`\`${SITE_FOLDER}/${file}\``);
        expect(named, file).toBe(written.has(file));
      }
      expect(readme.includes(`\`${REDIRECTS_CSV_PATH}\``)).toBe(
        written.has(REDIRECTS_CSV_PATH),
      );
      if (redirects) {
        expect(redirects).toMatch(/Netlify/);
        expect(redirects).toMatch(/Cloudflare Pages/);
        expect(redirects).toMatch(/Vercel/);
        expect(redirects).toMatch(/Apache/);
        expect(redirects).toMatch(/mod_rewrite/);
        expect(redirects).toMatch(/root of the domain/);
      }
    },
  );

  it("leaves out the redirects section when nothing redirects", async () => {
    for (const spec of [bare(), loadVariants()]) {
      const pkg = await pack(spec);
      expect(pkg.data.map((f) => f.path)).not.toContain(REDIRECTS_CSV_PATH);
      expect(section(pkg.readme.contents, "Redirects")).toBeUndefined();
    }
  });

  it.each(sites)(
    "%s: lists every data file, says data/ is not for upload, and the site folder is",
    async (_, load) => {
      const pkg = await pack(load());
      const what = section(pkg.readme.contents, "What is in this package")!;
      expect(what).toContain(`\`${SITE_FOLDER}/\``);
      expect(what).toContain("`data/`");
      expect(what).toMatch(/never upload/i);
      for (const { path } of pkg.data) {
        const named = path.startsWith("data/blog/")
          ? "`data/blog/`"
          : `\`${path}\``;
        expect(what, path).toContain(named);
      }
      expect(what).toMatch(/drafts/i);
    },
  );

  it("describes the blog's files only for a site with posts", async () => {
    const restaurant = (await pack(fixtureSpec("valid-restaurant"))).readme
      .contents;
    const blog = section(restaurant, "Blog posts")!;
    expect(blog).toContain("`data/blog/`");
    expect(blog).toContain("`data/blog.json`");
    expect(blog).toContain("`data/blog.csv`");
    expect(blog).toMatch(/drafts/i);
    expect(blog).toContain("`media/`");
    expect(blog).toMatch(/relative to the `site\/` folder/);
    expect(blog).toContain("'");
    expect(blog).toMatch(/formula/i);

    const studio = (await pack(fixtureSpec("valid-studio"))).readme.contents;
    expect(fixtureSpec("valid-studio").blog.posts).toHaveLength(0);
    expect(section(studio, "Blog posts")).toBeUndefined();
  });

  it("names the domain, and the social image's address on it", async () => {
    const readme = (await pack(fixtureSpec("valid-studio"))).readme.contents;
    const domain = section(readme, "Moving the domain")!;
    expect(domain).toContain("`studio-north.example`");
    expect(domain).toContain("`https://studio-north.example/`");
    expect(domain).toMatch(/DNS/);
    expect(domain).toMatch(/email/i);
    expect(domain).toMatch(/HTTPS/);
  });

  it("says to set a domain when the site has a social image and none is set", async () => {
    const spec = fixtureSpec("valid-restaurant");
    expect(spec.meta.domain).toBeUndefined();
    const domain = section(
      (await pack(spec)).readme.contents,
      "Moving the domain",
    )!;
    expect(domain).toMatch(/no domain/i);
    expect(domain).toMatch(/social/i);
    expect(domain).toMatch(/og:image/);
  });

  it("says nothing about a social image when the site has none", async () => {
    const spec = edited("valid-restaurant", (raw) => {
      delete raw.meta.seo.ogImage;
      for (const p of raw.pages) if (p.seo) delete p.seo.ogImage;
    });
    const domain = section(
      (await pack(spec)).readme.contents,
      "Moving the domain",
    )!;
    expect(domain).not.toMatch(/og:image/);
  });

  it("lists the YouTube, Vimeo and linked videos that stay online", async () => {
    const restaurant = fixtureSpec("valid-restaurant");
    expect(usedMediaIds(restaurant)).toContain("vid_tour");
    const videos = section(
      (await pack(restaurant)).readme.contents,
      "Videos that stay online",
    )!;
    expect(videos).toContain("A tour of Casa Lumi");
    expect(videos).toContain("YouTube");
    expect(videos).toContain("Vimeo");
    expect(videos).not.toContain("The oven, looping"); // uploaded: copied

    const studio = fixtureSpec("valid-studio");
    expect(usedMediaIds(studio)).toContain("vid_maya");
    const linked = section(
      (await pack(studio)).readme.contents,
      "Videos that stay online",
    )!;
    expect(linked).toContain("https://cdn.open-doors.example/maya.webm");
    expect(linked).not.toContain("showreel");
  });

  it("leaves out the videos section when every video shown is copied", async () => {
    const spec = edited("valid-studio", (raw) => {
      raw.mediaLibrary = raw.mediaLibrary.filter((m) => m.id !== "vid_maya");
      raw.pages = raw.pages.map((p) => ({
        ...p,
        sections: p.sections.filter(
          (s) => !JSON.stringify(s).includes("vid_maya"),
        ),
      }));
    });
    const readme = (await pack(spec)).readme.contents;
    expect(section(readme, "Videos that stay online")).toBeUndefined();
  });

  it("names each font, its licence only where it was checked, and which files are in the package", async () => {
    const studio = section(
      (await pack(fixtureSpec("valid-studio"))).readme.contents,
      "Fonts",
    )!;
    expect(studio).toContain("Space Grotesk");
    expect(studio).toContain("Inter");
    expect(studio).toContain("SIL Open Font License 1.1");
    // The curated families are in the package, with their licences.
    expect(studio).toMatch(/Space Grotesk[^\n]*`fonts\/space-grotesk\/`/);
    expect(studio).toMatch(/Inter[^\n]*`fonts\/inter\/`/);
    expect(studio).toContain("OFL.txt");
    expect(studio).not.toMatch(/not included in this package yet/i);
    expect(studio).not.toMatch(/googleapis|gstatic/);

    const restaurant = section(
      (await pack(fixtureSpec("valid-restaurant"))).readme.contents,
      "Fonts",
    )!;
    expect(restaurant).toContain("Cormorant Garamond");
    expect(restaurant).toContain("Lumi Sans");
    expect(restaurant).toMatch(/Lumi Sans[^\n]*not recorded/);
    expect(restaurant).toMatch(/Lumi Sans[^\n]*not in the package/);
    expect(restaurant).toMatch(
      /Cormorant Garamond[^\n]*`fonts\/cormorant-garamond\/`/,
    );
    expect(restaurant).toMatch(/similar font from their own device/);

    const uncurated = section(
      (
        await pack(
          edited("valid-studio", (raw) => {
            raw.design.tokens.fonts.body = {
              family: "Comic Neue",
              source: "google",
            };
          }),
        )
      ).readme.contents,
      "Fonts",
    )!;
    expect(uncurated).toMatch(/Comic Neue[^\n]*not checked/);
    expect(uncurated).toMatch(/Comic Neue[^\n]*not in the package/);
  });

  it("lists a font a single section chooses", async () => {
    const spec = edited("valid-studio", (raw) => {
      const s = raw.pages[0]!.sections[0]!;
      s.style = {
        ...s.style,
        headingFont: { family: "Lora", source: "google" },
      };
    });
    const fonts = section((await pack(spec)).readme.contents, "Fonts")!;
    expect(fonts).toContain("Lora");
  });

  it("lists the recorded licence notes of the media shown, without vouching for them", async () => {
    const studio = section(
      (await pack(fixtureSpec("valid-studio"))).readme.contents,
      "Media and licences",
    )!;
    expect(studio).toContain(`\`${SITE_FOLDER}/media/img_team.jpg\``);
    expect(studio).toContain("Photo by L. Berg");
    expect(studio).toContain("Used with permission from Open Doors");
    expect(studio).toMatch(/not checked/i);

    const restaurant = section(
      (await pack(fixtureSpec("valid-restaurant"))).readme.contents,
      "Media and licences",
    )!;
    expect(restaurant).toContain("Photo by C. Walsh");
  });

  it("says when no licence notes were recorded", async () => {
    const spec = edited("valid-studio", (raw) => {
      for (const m of raw.mediaLibrary) delete m.licenceNote;
    });
    const media = section(
      (await pack(spec)).readme.contents,
      "Media and licences",
    )!;
    expect(media).toMatch(/no licence notes/i);
  });

  it("escapes Markdown in text from the spec", async () => {
    const spec = edited("valid-studio", (raw) => {
      raw.meta.name = "North | <b>Studio</b> *one*";
      const team = raw.mediaLibrary.find((m) => m.id === "img_team")!;
      team.licenceNote = "Photo [link](https://x.example) | by `L`\nBerg";
    });
    const readme = (await pack(spec)).readme.contents;
    expect(readme).toContain("# North \\| \\<b\\>Studio\\</b\\> \\*one\\*");
    expect(readme).toContain(
      "Photo \\[link\\](https://x.example) \\| by \\`L\\` Berg",
    );
    expect(readme).not.toContain("<b>");
  });

  it.each(sites)(
    "%s: is deterministic and names none of our domains",
    async (_, load) => {
      const spec = load();
      const a = (await pack(spec)).readme;
      const b = (await pack(structuredClone(spec))).readme;
      expect(a).toEqual(b);
      const input = JSON.stringify(spec);
      for (const domain of FIRST_PARTY_DOMAINS)
        if (!input.includes(domain)) expect(a.contents).not.toContain(domain);
    },
  );

  it("is the same from exportReadme as in the package, and refuses an invalid spec", async () => {
    const spec = fixtureSpec("valid-restaurant");
    const pkg: ExportPackage = await pack(spec);
    expect(exportReadme(spec, pkg)).toEqual(pkg.readme);
    expect(() =>
      exportReadme(invalidFixture("bad-font-family"), pkg),
    ).toThrow();
  });

  it.each(sites)(
    "%s: the package carries the README and counts it in totalBytes",
    async (_, load) => {
      const pkg = await pack(load());
      expect(pkg.files.map((f) => f.path)).not.toContain(README_PATH);
      expect(pkg.data.map((f) => f.path)).not.toContain(README_PATH);
      expect(pkg.totalBytes).toBe(
        packageSize(
          [...pkg.files, ...pkg.data, pkg.readme],
          [...pkg.media, ...pkg.fonts],
        ),
      );
    },
  );
});
