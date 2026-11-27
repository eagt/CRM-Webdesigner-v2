import { describe, expect, it } from "vitest";
import {
  imageItemSchema,
  imageSrcSet,
  parseVideoLink,
  responsiveWidths,
  type ImageMedia,
} from "@/spec";

const image = (extra: Partial<ImageMedia> = {}): ImageMedia => ({
  id: "i",
  kind: "image",
  url: "/o.jpg",
  alt: "x",
  width: 2000,
  height: 1000,
  ...extra,
});

describe("responsiveWidths", () => {
  it("makes every standard width below the original", () => {
    expect(responsiveWidths(2000)).toEqual([480, 960, 1600]);
    expect(responsiveWidths(1000)).toEqual([480, 960]);
    expect(responsiveWidths(961)).toEqual([480, 960]);
  });
  it("makes nothing for a small image, or one exactly as wide", () => {
    expect(responsiveWidths(480)).toEqual([]);
    expect(responsiveWidths(100)).toEqual([]);
    expect(responsiveWidths(960)).toEqual([480]);
  });
});

describe("variants and srcset", () => {
  it("is absent without variants", () => {
    expect(imageSrcSet(image())).toBeUndefined();
    expect(imageSrcSet(image({ variants: [] }))).toBeUndefined();
  });
  it("lists the variants and the original, narrowest first", () => {
    const set = imageSrcSet(
      image({
        variants: [
          { url: "/b.jpg", width: 960 },
          { url: "/a.jpg", width: 480 },
        ],
      }),
    );
    expect(set).toBe("/a.jpg 480w, /b.jpg 960w, /o.jpg 2000w");
  });
  it("ignores a variant as wide as the original", () => {
    expect(
      imageSrcSet(image({ variants: [{ url: "/c.jpg", width: 2000 }] })),
    ).toBe("/o.jpg 2000w");
  });
  it("the schema refuses repeated widths and more than 6", () => {
    const dup = image({
      variants: [
        { url: "/a", width: 5 },
        { url: "/b", width: 5 },
      ],
    });
    expect(imageItemSchema.safeParse(dup).success).toBe(false);
    const many = image({
      variants: Array.from({ length: 7 }, (_, i) => ({
        url: `/v${i}.jpg`,
        width: i + 1,
      })),
    });
    expect(imageItemSchema.safeParse(many).success).toBe(false);
    expect(
      imageItemSchema.safeParse(image({ variants: [{ url: "/a", width: 5 }] }))
        .success,
    ).toBe(true);
  });
});

describe("parseVideoLink", () => {
  const yt = "dQw4w9WgXcQ";
  it.each([
    `https://www.youtube.com/watch?v=${yt}`,
    `https://youtube.com/watch?v=${yt}&t=10s&list=x`,
    `https://m.youtube.com/watch?v=${yt}`,
    `https://youtu.be/${yt}?si=abc`,
    `https://www.youtube.com/embed/${yt}`,
    `https://www.youtube-nocookie.com/embed/${yt}`,
    `https://www.youtube.com/shorts/${yt}`,
    `  https://youtu.be/${yt}  `,
  ])("reads YouTube %s", (link) =>
    expect(parseVideoLink(link)).toEqual({ type: "youtube", videoId: yt }),
  );
  it.each([
    ["https://vimeo.com/123456789", "123456789"],
    ["https://www.vimeo.com/123456789?share=copy", "123456789"],
    ["https://vimeo.com/channels/staffpicks/123456789", "123456789"],
    ["https://player.vimeo.com/video/987654", "987654"],
  ])("reads Vimeo %s", (link, id) =>
    expect(parseVideoLink(link)).toEqual({ type: "vimeo", videoId: id }),
  );
  it.each([
    "",
    "dQw4w9WgXcQ",
    "javascript:alert(1)",
    `ftp://youtu.be/${yt}`,
    `https://evil.example/watch?v=${yt}`,
    `https://youtube.com.evil.example/watch?v=${yt}`,
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/",
    "https://vimeo.com/about",
    "https://vimeo.com/1234567890123",
    "https://player.vimeo.com/foo/123",
  ])("refuses %j", (link) => expect(parseVideoLink(link)).toBeNull());
});
