import { describe, expect, it, vi } from "vitest";
import { buildExportPackage } from "@/export/package";
import {
  exportMedia,
  fetchExportMedia,
  isLargePackage,
  LARGE_PACKAGE_BYTES,
  MEDIA_FOLDER,
  packageSize,
  type MediaFetcher,
} from "@/export/media";
import { readSectionCss } from "@/renderer/section-css";
import { brandPalette, type SiteSpec } from "@/spec";
import { editedSpec, fixtureSpec } from "../renderer/helpers";
import { mockFontFetcher } from "../helpers/font-fetcher";

// P9.2: the export carries a copy of every media file the site shows, in one
// folder, under names made from the library id (stable, collision-free), and
// only those. The bytes come through a `MediaFetcher`, so the builder stays
// pure and the tests make no request.

const sectionCss = readSectionCss();

type Raw = {
  meta: Record<string, unknown>;
  mediaLibrary: Record<string, unknown>[];
  design: { tokens: Record<string, unknown> };
  pages: { slug: string; sections: Record<string, unknown>[] }[];
  blog: { posts: Record<string, unknown>[] };
};

const image = (id: string, url: string, width = 800) => ({
  id,
  kind: "image",
  url,
  alt: id,
  width,
  height: 600,
});

/** The restaurant with media in every place the spec can use one, and some it never shows. */
const rich = (darkTheme = false): SiteSpec =>
  editedSpec("valid-restaurant", (json) => {
    const raw = json as unknown as Raw;
    raw.mediaLibrary.push(
      image("img_unused", "https://images.casalumi.example/unused.jpg"),
      image("img_draft", "https://images.casalumi.example/draft.jpg"),
      image("img_body", "https://images.casalumi.example/body.jpg"),
      image("img_draft_body", "https://images.casalumi.example/draft-body.jpg"),
      image("img_brand", "https://images.casalumi.example/brand.png"),
      image("img_brand_dark", "https://images.casalumi.example/brand-dark.png"),
    );
    const pizza = raw.mediaLibrary.find((m) => m.id === "img_pizza");
    if (pizza)
      pizza.variants = [
        {
          url: "https://images.casalumi.example/margherita-960.jpg",
          width: 960,
        },
        {
          url: "https://images.casalumi.example/margherita-480.jpg",
          width: 480,
        },
      ];
    raw.meta.logo = "img_brand";
    raw.meta.darkLogo = "img_brand_dark";
    if (darkTheme) {
      const { colors, darkColors } = brandPalette(
        { brandColor: "#b45309" },
        undefined,
        "both",
      );
      raw.design.tokens.colors = colors;
      raw.design.tokens.darkColors = darkColors;
    }
    // The team section (the only user of img_marco) is hidden.
    const visit = raw.pages.find((p) => p.slug === "visit/find-us");
    const team = visit?.sections.find((s) => s.type === "team");
    if (team) team.visible = false;
    const [summer, , draft] = raw.blog.posts;
    if (summer)
      summer.body = `${String(summer.body)}\n\n![Dough](media:img_body)`;
    if (draft) {
      draft.cover = "img_draft";
      draft.body = "![Draft](media:img_draft_body)";
    }
  });

const pathsOf = (spec: SiteSpec) => exportMedia(spec).map((m) => m.path);

describe("exportMedia: which files, under which names", () => {
  it("lists the studio's media in library order, named by id, with their sources", () => {
    expect(exportMedia(fixtureSpec("valid-studio"))).toEqual([
      {
        path: "media/img_og.jpg",
        source: "https://assets.studio-north.example/og.jpg",
        mediaId: "img_og",
      },
      {
        path: "media/img_icon.png",
        source: "https://assets.studio-north.example/icon.png",
        mediaId: "img_icon",
      },
      {
        path: "media/img_team.jpg",
        source: "/media/team.jpg",
        mediaId: "img_team",
      },
      {
        path: "media/img_work_1.jpg",
        source: "https://assets.studio-north.example/work-1.jpg",
        mediaId: "img_work_1",
      },
      {
        path: "media/img_work_2.jpg",
        source: "https://assets.studio-north.example/work-2.jpg",
        mediaId: "img_work_2",
      },
      {
        path: "media/img_work_3.jpg",
        source: "https://assets.studio-north.example/work-3.jpg",
        mediaId: "img_work_3",
      },
      {
        path: "media/img_maya.jpg",
        source: "/media/maya.jpg",
        mediaId: "img_maya",
      },
      {
        path: "media/img_lena.jpg",
        source: "/media/lena.jpg",
        mediaId: "img_lena",
      },
      {
        path: "media/vid_showreel.mp4",
        source: "/media/showreel.mp4",
        mediaId: "vid_showreel",
      },
      {
        path: "media/vid_showreel.1.en.vtt",
        source: "/media/showreel.en.vtt",
        mediaId: "vid_showreel",
      },
      {
        path: "media/vid_showreel.2.de.vtt",
        source: "/media/showreel.de.vtt",
        mediaId: "vid_showreel",
      },
    ]);
  });

  it("copies an uploaded video, and keeps url, YouTube and Vimeo videos as links", () => {
    const studio = pathsOf(fixtureSpec("valid-studio"));
    expect(studio).toContain("media/vid_showreel.mp4");
    expect(studio.some((p) => p.includes("vid_maya"))).toBe(false); // source url
    const restaurant = pathsOf(fixtureSpec("valid-restaurant"));
    expect(restaurant).toContain("media/vid_ambient.mp4"); // source upload
    expect(restaurant.some((p) => p.includes("vid_tour"))).toBe(false); // youtube
    expect(restaurant.some((p) => p.includes("vid_review"))).toBe(false); // vimeo
  });

  it("copies the srcset copies of an image, smallest first", () => {
    const paths = pathsOf(rich());
    const at = paths.indexOf("media/img_pizza.jpg");
    expect(paths.slice(at, at + 3)).toEqual([
      "media/img_pizza.jpg",
      "media/img_pizza.480w.jpg",
      "media/img_pizza.960w.jpg",
    ]);
  });

  it("copies the logo, a published post's cover and the pictures in its body", () => {
    const paths = pathsOf(rich());
    expect(paths).toContain("media/img_brand.png");
    expect(paths).toContain("media/img_blog_cover.jpg");
    expect(paths).toContain("media/img_body.jpg");
  });

  it("leaves out media the site never shows", () => {
    const paths = pathsOf(rich());
    for (const id of [
      "img_unused", // in the library only
      "img_marco", // only in a hidden section
      "img_draft", // a draft's cover
      "img_draft_body", // in a draft's body
      "img_brand_dark", // a dark logo on a site with no dark theme
    ])
      expect(
        paths.some((p) => p.startsWith(`media/${id}.`)),
        id,
      ).toBe(false);
  });

  it("copies the dark logo when the site has a dark theme", () => {
    expect(pathsOf(rich(true))).toContain("media/img_brand_dark.png");
  });

  it("writes one file for an address two items share", () => {
    const spec = editedSpec("valid-studio", (json) => {
      const raw = json as unknown as Raw;
      const lena = raw.mediaLibrary.find((m) => m.id === "img_lena");
      if (lena) lena.url = "/media/maya.jpg";
    });
    const media = exportMedia(spec);
    expect(media.filter((m) => m.source === "/media/maya.jpg")).toEqual([
      {
        path: "media/img_maya.jpg",
        source: "/media/maya.jpg",
        mediaId: "img_maya",
      },
    ]);
  });

  it("keeps names distinct on a file system that ignores case", () => {
    const spec = editedSpec("valid-studio", (json) => {
      const raw = json as unknown as Raw;
      raw.mediaLibrary.push(image("IMG_TEAM", "/media/TEAM.JPG", 1600));
      const about = raw.pages[0]?.sections.find((s) => s.type === "about");
      if (about) (about.media as string[]).push("IMG_TEAM");
    });
    const paths = pathsOf(spec);
    expect(paths).toContain("media/img_team.jpg");
    expect(paths).toContain("media/IMG_TEAM~2.jpg");
    const folded = paths.map((p) => p.toLowerCase());
    expect(new Set(folded).size).toBe(folded.length);
  });

  it("takes the extension from the address's path only, and falls back to .bin", () => {
    const spec = editedSpec("valid-studio", (json) => {
      const raw = json as unknown as Raw;
      const team = raw.mediaLibrary.find((m) => m.id === "img_team");
      if (team) team.url = "https://cdn.example/photo.JPEG?w=1600#x";
      const maya = raw.mediaLibrary.find((m) => m.id === "img_maya");
      if (maya) maya.url = "https://cdn.example/image?id=4";
      const lena = raw.mediaLibrary.find((m) => m.id === "img_lena");
      if (lena) lena.url = "https://cdn.example/x.php";
    });
    const paths = pathsOf(spec);
    expect(paths).toContain("media/img_team.jpeg");
    expect(paths).toContain("media/img_maya.bin");
    expect(paths).toContain("media/img_lena.bin");
  });

  it("puts every file in the media folder, with no two alike", () => {
    for (const spec of [fixtureSpec("valid-studio"), rich(true)]) {
      const paths = pathsOf(spec);
      expect(new Set(paths).size).toBe(paths.length);
      for (const path of paths)
        expect(path).toMatch(new RegExp(`^${MEDIA_FOLDER}/[A-Za-z0-9_~.-]+$`));
    }
  });

  it("is deterministic", () => {
    expect(exportMedia(rich(true))).toEqual(
      exportMedia(structuredClone(rich(true))),
    );
  });
});

const bytes = (n: number) => new Uint8Array(n).fill(7);

describe("fetchExportMedia", () => {
  it("fetches each file once, through the fetcher, and keeps the list's order", async () => {
    const fetch = vi.fn(async (source: string) => bytes(source.length));
    const fetcher: MediaFetcher = { fetch };
    const media = exportMedia(fixtureSpec("valid-studio"));
    const files = await fetchExportMedia(media, fetcher);
    expect(files.map((f) => f.path)).toEqual(media.map((m) => m.path));
    expect(fetch.mock.calls.map(([s]) => s).sort()).toEqual(
      media.map((m) => m.source).sort(),
    );
    expect(files[2]?.bytes).toEqual(bytes("/media/team.jpg".length));
  });

  it("names the file and its source when a fetch fails", async () => {
    const fetcher: MediaFetcher = {
      fetch: async (source) => {
        if (source === "/media/team.jpg") throw new Error("404");
        return bytes(1);
      },
    };
    await expect(
      fetchExportMedia(exportMedia(fixtureSpec("valid-studio")), fetcher),
    ).rejects.toThrow(/media\/img_team\.jpg.*\/media\/team\.jpg.*404/);
  });
});

describe("package size", () => {
  it("adds the text files' UTF-8 bytes and the media bytes", () => {
    expect(
      packageSize(
        [{ path: "a.html", contents: "é1" }],
        [{ path: "media/x.jpg", bytes: bytes(10) }],
      ),
    ).toBe(13);
  });

  it("calls a package large from LARGE_PACKAGE_BYTES on", () => {
    expect(isLargePackage(LARGE_PACKAGE_BYTES - 1)).toBe(false);
    expect(isLargePackage(LARGE_PACKAGE_BYTES)).toBe(true);
  });
});

describe("buildExportPackage", () => {
  it("returns the pages, the media files, the total size and whether it is large", async () => {
    const spec = fixtureSpec("valid-studio");
    const fetcher: MediaFetcher = { fetch: async () => bytes(100) };
    const pkg = await buildExportPackage(spec, {
      sectionCss,
      fetcher,
      fontFetcher: mockFontFetcher(),
    });
    expect(pkg.media.map((m) => m.path)).toEqual(pathsOf(spec));
    expect(pkg.files.some((f) => f.path === "index.html")).toBe(true);
    expect(pkg.totalBytes).toBe(
      packageSize(
        [...pkg.files, ...pkg.data, pkg.readme],
        [...pkg.media, ...pkg.fonts],
      ),
    );
    expect(pkg.large).toBe(false);
  });

  it("flags a large package", async () => {
    const big = bytes(LARGE_PACKAGE_BYTES / 4); // one buffer, shared
    const fetcher: MediaFetcher = { fetch: async () => big };
    const pkg = await buildExportPackage(fixtureSpec("valid-studio"), {
      sectionCss,
      fetcher,
      fontFetcher: mockFontFetcher(),
    });
    expect(pkg.large).toBe(true);
  });
});
