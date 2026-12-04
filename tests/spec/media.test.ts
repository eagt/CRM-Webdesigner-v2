import { describe, expect, it } from "vitest";
import { siteSpecSchema, specBlocks } from "@/spec";
import { at, brokenSpec, type Json } from "./helpers";
import { clip, example, specWithSection } from "./section-examples";

function issuePaths(input: unknown): string[] {
  const result = siteSpecSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.path.join("."));
}

function expectRejectedAt(input: unknown, path: string) {
  expect(siteSpecSchema.safeParse(input).success).toBe(false);
  expect(issuePaths(input)).toContain(path);
}

const video = (edit?: (v: Json) => void): Json => {
  const v = clip();
  edit?.(v);
  return v;
};

/** The valid fixture plus a video in the media library. */
function withVideo(v: Json = clip()): Json {
  return brokenSpec((s) => (s.mediaLibrary as Json[]).push(v));
}

describe("video sources", () => {
  it.each([
    [
      "an uploaded file",
      { type: "upload", url: "/media/clip.mp4", mimeType: "video/mp4" },
    ],
    [
      "an uploaded file on a full url",
      {
        type: "upload",
        url: "https://x.supabase.example/clip.webm",
        mimeType: "video/webm",
      },
    ],
    [
      "a file the client hosts",
      {
        type: "url",
        url: "https://client.example/film.mp4",
        mimeType: "video/mp4",
      },
    ],
    ["a YouTube embed", { type: "youtube", videoId: "dQw4w9WgXcQ" }],
    ["a Vimeo embed", { type: "vimeo", videoId: "76979871" }],
  ])("accepts %s", (_name, source) => {
    const spec = withVideo(video((v) => (v.source = source)));
    expect(siteSpecSchema.safeParse(spec).error?.issues).toBeUndefined();
  });

  it.each([
    ["an unknown source type", { type: "tiktok", videoId: "x" }],
    [
      "a client-hosted file on a relative path (it must be a full url)",
      { type: "url", url: "/film.mp4", mimeType: "video/mp4" },
    ],
    [
      "an upload without a mime type",
      { type: "upload", url: "/media/clip.mp4" },
    ],
    [
      "a mime type that is not mp4 or webm",
      { type: "upload", url: "/media/clip.mov", mimeType: "video/quicktime" },
    ],
    ["a YouTube id of the wrong length", { type: "youtube", videoId: "short" }],
    [
      "a YouTube embed given as a url (only ids are stored)",
      { type: "youtube", url: "https://youtube.com/watch?v=dQw4w9WgXcQ" },
    ],
    [
      "a YouTube id with markup in it",
      { type: "youtube", videoId: 'a"><script>1' },
    ],
    ["a non-numeric Vimeo id", { type: "vimeo", videoId: "abc" }],
    [
      "an unknown key on an upload",
      {
        type: "upload",
        url: "/a.mp4",
        mimeType: "video/mp4",
        autoplay: true,
      },
    ],
  ])("rejects %s", (_name, source) => {
    const spec = withVideo(video((v) => (v.source = source)));
    expect(siteSpecSchema.safeParse(spec).success).toBe(false);
    expect(
      issuePaths(spec).some((p) => p.startsWith("mediaLibrary.1.source")),
    ).toBe(true);
  });
});

describe("video items", () => {
  it("accepts every optional key", () => {
    const spec = withVideo(
      video((v) => {
        v.poster = "media_hero";
        v.captions = [{ language: "en-GB", url: "/media/clip.en.vtt" }];
        v.width = 1920;
        v.height = 1080;
        v.licenceNote = "Filmed by the client";
      }),
    );
    expect(siteSpecSchema.safeParse(spec).error?.issues).toBeUndefined();
  });

  it.each([
    ["a missing title", "title", undefined],
    ["an empty title", "title", ""],
    ["a missing source", "source", undefined],
    ["a zero width", "width", 0],
    ["a fractional height", "height", 10.5],
    ["an empty licence note", "licenceNote", ""],
    ["an id with spaces", "id", "my clip"],
    ["a captions list that is not an array", "captions", "en"],
    [
      "a caption in a bad language",
      "captions",
      [{ language: "English", url: "/a.vtt" }],
    ],
    ["a caption without a url", "captions", [{ language: "en" }]],
  ])("rejects %s", (_name, key, value) => {
    const spec = withVideo(
      video((v) => {
        if (value === undefined) delete v[key];
        else v[key] = value;
      }),
    );
    expect(
      issuePaths(spec).some((p) => p.startsWith(`mediaLibrary.1.${key}`)),
    ).toBe(true);
  });

  it("rejects an image-only key on a video (alt)", () => {
    const spec = withVideo(video((v) => (v.alt = "x")));
    expect(issuePaths(spec)).toContain("mediaLibrary.1");
  });

  it("rejects a video-only key on an image (source)", () => {
    const spec = brokenSpec((s) => {
      at(s, "mediaLibrary", 0).source = {
        type: "youtube",
        videoId: "dQw4w9WgXcQ",
      };
    });
    expect(issuePaths(spec)).toContain("mediaLibrary.0");
  });
});

describe("media kind", () => {
  it("rejects a media item with no kind (the P1.1 shape)", () => {
    const spec = brokenSpec((s) => delete at(s, "mediaLibrary", 0).kind);
    expect(siteSpecSchema.safeParse(spec).success).toBe(false);
    expect(
      specBlocks.mediaItem.safeParse(at(spec, "mediaLibrary", 0)).success,
    ).toBe(false);
  });

  it("rejects an unknown kind", () => {
    const spec = brokenSpec((s) => (at(s, "mediaLibrary", 0).kind = "audio"));
    expect(siteSpecSchema.safeParse(spec).success).toBe(false);
  });
});

describe("video poster", () => {
  it("must exist", () => {
    const spec = withVideo(video((v) => (v.poster = "nope")));
    expectRejectedAt(spec, "mediaLibrary.1.poster");
  });

  it("must be an image, not another video", () => {
    const spec = brokenSpec((s) => {
      const list = s.mediaLibrary as Json[];
      list.push(clip(), { ...clip(), id: "media_clip2", poster: "media_clip" });
    });
    expectRejectedAt(spec, "mediaLibrary.2.poster");
  });
});

describe("what a slot accepts", () => {
  it.each([
    ["hero", "visual"],
    ["about", "visual"],
    ["cta", "visual"],
  ] as const)("a %s %s takes a video as well as an image", (type, key) => {
    const section = example(type);
    (at(section, "content") as Json)[key] = "media_clip";
    section.media = ["media_hero", "media_clip"];
    const spec = specWithSection(section);
    expect(siteSpecSchema.safeParse(spec).error?.issues).toBeUndefined();
  });

  it("a gallery can hold videos", () => {
    const spec = withVideo();
    at(spec, "galleries", 0).items = [
      { mediaId: "media_hero" },
      { mediaId: "media_clip", caption: "Shaping a loaf" },
    ];
    expect(siteSpecSchema.safeParse(spec).error?.issues).toBeUndefined();
  });

  it("a section's media list can include videos", () => {
    const section = example("hero");
    section.media = ["media_hero", "media_clip"];
    expect(siteSpecSchema.safeParse(specWithSection(section)).success).toBe(
      true,
    );
  });

  it.each([
    [
      "the favicon",
      (s: Json) => (at(s, "meta").favicon = "media_clip"),
      "meta.favicon",
    ],
    [
      "the site og image",
      (s: Json) => (at(s, "meta", "seo").ogImage = "media_clip"),
      "meta.seo.ogImage",
    ],
    [
      "a page og image",
      (s: Json) => (at(s, "pages", 0).seo = { ogImage: "media_clip" }),
      "pages.0.seo.ogImage",
    ],
    [
      "a blog cover",
      (s: Json) =>
        (at(s, "blog").posts = [
          {
            id: "p",
            slug: "p",
            title: "P",
            date: "2026-01-01",
            author: "A",
            tags: [],
            excerpt: "",
            body: "",
            status: "draft",
            cover: "media_clip",
          },
        ]),
      "blog.posts.0.cover",
    ],
  ])("rejects a video as %s", (_name, edit, path) => {
    const spec = withVideo();
    edit(spec);
    expectRejectedAt(spec, path);
  });

  it.each([
    ["services", "items.0.image"],
    ["features", "items.0.image"],
    ["testimonials", "items.0.avatar"],
    ["team", "members.0.photo"],
    ["footer", "logo"],
    ["custom", "blocks.2.image"],
    ["custom", "blocks.4.columns.1.blocks.0.image"],
  ] as const)(
    "rejects a video in the image-only slot %s content.%s",
    (type, path) => {
      const section = example(type);
      const keys = path.split(".");
      const last = keys.pop()!;
      const parent = at(
        at(section, "content"),
        ...keys.map((k) => (/^\d+$/.test(k) ? Number(k) : k)),
      );
      parent[last] = "media_clip";
      section.media = ["media_hero", "media_clip"];
      const spec = specWithSection(section);
      expectRejectedAt(spec, `pages.0.sections.0.content.${path}`);
      const message = siteSpecSchema
        .safeParse(spec)
        .error?.issues.find(
          (i) => i.path.join(".") === `pages.0.sections.0.content.${path}`,
        )?.message;
      expect(message).toMatch(/is a video, but an image is needed/);
    },
  );

  it("rejects an image in the video-only slot (testimonial video)", () => {
    const section = example("testimonials");
    at(at(section, "content"), "items", 0).video = "media_hero";
    const spec = specWithSection(section);
    expectRejectedAt(spec, "pages.0.sections.0.content.items.0.video");
    const message = siteSpecSchema
      .safeParse(spec)
      .error?.issues.find(
        (i) => i.path.join(".") === "pages.0.sections.0.content.items.0.video",
      )?.message;
    expect(message).toMatch(/is an image, but a video is needed/);
  });

  it("still requires a used video to be listed in the section's media", () => {
    const section = example("hero");
    at(section, "content").visual = "media_clip";
    section.media = ["media_hero"];
    expectRejectedAt(
      specWithSection(section),
      "pages.0.sections.0.content.visual",
    );
  });
});
