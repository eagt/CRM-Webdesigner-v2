import { describe, expect, it, vi } from "vitest";
import {
  classifyVideoAddress,
  uploadImage,
  uploadVideo,
  videoFromLink,
} from "@/editor/media-upload";
import type { PrepareRequest } from "@/crm/media/uploads";
import type { MediaHost } from "@/editor/media-types";
import { imageItemSchema, videoItemSchema } from "@/spec";

// P4.4: the steps of adding media, with a fake host (no browser, no network).

const MB = 1024 * 1024;
const file = (name: string, type: string, size = 100) =>
  new File([new Uint8Array(size)], name, { type });

function host(overrides: Partial<MediaHost> = {}) {
  const prepared: unknown[] = [];
  const sent: { url: string; type: string }[] = [];
  const fake: MediaHost = {
    maxUploadBytes: 5 * MB,
    usedBytes: 0,
    prepare: vi.fn(async (request: PrepareRequest) => {
      prepared.push(request);
      return {
        ok: true as const,
        limitBytes: 5 * MB,
        uploads: request.files.map((f, i) => ({
          path: `org/x/${i}`,
          signedUrl: `https://signed.test/${prepared.length}-${i}`,
          publicUrl: `https://cdn.test/${f.width ?? "orig"}-${f.name}`,
        })),
      };
    }),
    send: vi.fn(async (url, blob) => {
      sent.push({ url, type: blob.type });
      return { ok: true };
    }),
    readImage: vi.fn(async () => ({ width: 2000, height: 1000 })),
    resize: vi.fn(
      async (f, width) =>
        new File([new Uint8Array(10 + width)], f.name, { type: "image/webp" }),
    ),
    ...overrides,
  };
  return { fake, prepared, sent };
}

describe("uploadImage", () => {
  it("sends the original and the smaller copies, and builds a valid item", async () => {
    const { fake, prepared, sent } = host();
    const result = await uploadImage(
      fake,
      {
        file: file("Shop.jpg", "image/jpeg"),
        alt: "  The shop  ",
        licenceNote: " CC0 ",
      },
      "image-1",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.item).toEqual({
      id: "image-1",
      kind: "image",
      url: "https://cdn.test/orig-Shop.jpg",
      alt: "The shop",
      width: 2000,
      height: 1000,
      variants: [
        { url: "https://cdn.test/480-Shop.jpg", width: 480 },
        { url: "https://cdn.test/960-Shop.jpg", width: 960 },
        { url: "https://cdn.test/1600-Shop.jpg", width: 1600 },
      ],
      licenceNote: "CC0",
    });
    expect(imageItemSchema.safeParse(result.item).success).toBe(true);
    // One request for all four files, the original first.
    expect(prepared).toHaveLength(1);
    expect(sent).toHaveLength(4);
    expect(sent[1].type).toBe("image/webp");
  });

  it("makes no copies for a small image or a GIF", async () => {
    const small = host({
      readImage: async () => ({ width: 300, height: 200 }),
    });
    const a = await uploadImage(
      small.fake,
      { file: file("a.png", "image/png"), alt: "a" },
      "i",
    );
    expect(a.ok && a.item.variants).toBeUndefined();
    expect(small.sent).toHaveLength(1);
    const gif = host();
    const b = await uploadImage(
      gif.fake,
      { file: file("a.gif", "image/gif"), alt: "a" },
      "i",
    );
    expect(b.ok && b.item.variants).toBeUndefined();
    expect(gif.fake.resize).not.toHaveBeenCalled();
  });

  it("leaves out a copy the browser could not make", async () => {
    const { fake } = host({
      resize: async (f, width) =>
        width === 960
          ? null
          : new File([new Uint8Array(5)], f.name, { type: "image/webp" }),
    });
    const result = await uploadImage(
      fake,
      { file: file("a.jpg", "image/jpeg"), alt: "a" },
      "i",
    );
    expect(result.ok && result.item.variants?.map((v) => v.width)).toEqual([
      480, 1600,
    ]);
  });

  it("refuses before sending: wrong type, empty, over the limit", async () => {
    const { fake } = host();
    expect(
      await uploadImage(
        fake,
        { file: file("a.svg", "image/svg+xml"), alt: "a" },
        "i",
      ),
    ).toMatchObject({ ok: false, reason: "type" });
    expect(
      await uploadImage(
        fake,
        { file: file("a.png", "image/png", 0), alt: "a" },
        "i",
      ),
    ).toMatchObject({ ok: false, reason: "empty" });
    expect(
      await uploadImage(
        fake,
        { file: file("a.png", "image/png", 5 * MB + 1), alt: "a" },
        "i",
      ),
    ).toMatchObject({
      ok: false,
      reason: "too-large",
      limitBytes: 5 * MB,
    });
    expect(fake.prepare).not.toHaveBeenCalled();
  });

  it("reports an unreadable image, a server refusal and a failed send", async () => {
    const unreadable = host({
      readImage: async () => {
        throw new Error("x");
      },
    });
    expect(
      await uploadImage(
        unreadable.fake,
        { file: file("a.png", "image/png"), alt: "a" },
        "i",
      ),
    ).toMatchObject({ ok: false, reason: "unreadable" });

    const full = host({
      prepare: async () => ({ ok: false, reason: "storage-full" }),
    });
    expect(
      await uploadImage(
        full.fake,
        { file: file("a.png", "image/png"), alt: "a" },
        "i",
      ),
    ).toMatchObject({ ok: false, reason: "storage-full" });

    const signedOut = host({
      prepare: async () => ({ ok: false, reason: "signed-out" }),
    });
    expect(
      await uploadImage(
        signedOut.fake,
        { file: file("a.png", "image/png"), alt: "a" },
        "i",
      ),
    ).toMatchObject({ ok: false, reason: "signed-out" });

    const broken = host({ send: async () => ({ ok: false }) });
    expect(
      await uploadImage(
        broken.fake,
        { file: file("a.png", "image/png"), alt: "a" },
        "i",
      ),
    ).toMatchObject({ ok: false, reason: "failed" });
    const thrown = host({
      send: async () => {
        throw new Error("net");
      },
    });
    expect(
      await uploadImage(
        thrown.fake,
        { file: file("a.png", "image/png"), alt: "a" },
        "i",
      ),
    ).toMatchObject({ ok: false, reason: "failed" });
  });
});

describe("uploadVideo", () => {
  it("uploads the video and its captions and builds a valid item", async () => {
    const { fake, prepared } = host();
    const result = await uploadVideo(
      fake,
      {
        file: file("Tour.mp4", "video/mp4", 1000),
        title: "Studio tour",
        captions: { file: file("tour.vtt", "text/vtt"), language: "en" },
      },
      "video-1",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.item).toMatchObject({
      kind: "video",
      source: {
        type: "upload",
        url: "https://cdn.test/orig-Tour.mp4",
        mimeType: "video/mp4",
      },
      captions: [{ language: "en", url: "https://cdn.test/orig-tour.vtt" }],
    });
    expect(videoItemSchema.safeParse(result.item).success).toBe(true);
    expect(prepared.map((p) => (p as { kind: string }).kind)).toEqual([
      "video",
      "captions",
    ]);
  });

  it("checks the file type and the captions file before sending", async () => {
    const { fake } = host();
    expect(
      await uploadVideo(
        fake,
        { file: file("a.mov", "video/quicktime"), title: "t" },
        "v",
      ),
    ).toMatchObject({ reason: "type" });
    expect(
      await uploadVideo(
        fake,
        {
          file: file("a.mp4", "video/mp4"),
          title: "t",
          captions: { file: file("a.txt", "text/plain"), language: "en" },
        },
        "v",
      ),
    ).toMatchObject({ reason: "type" });
    expect(fake.prepare).not.toHaveBeenCalled();
  });
});

describe("video addresses", () => {
  it("classifies embeds, files and the rest", () => {
    expect(classifyVideoAddress("https://youtu.be/dQw4w9WgXcQ")).toEqual({
      kind: "embed",
    });
    expect(classifyVideoAddress("https://cdn.example/a/b.MP4?x=1")).toEqual({
      kind: "file",
      mimeType: "video/mp4",
    });
    expect(classifyVideoAddress("https://cdn.example/a.webm")).toEqual({
      kind: "file",
      mimeType: "video/webm",
    });
    for (const bad of [
      "",
      "nope",
      "ftp://x/a.mp4",
      "https://x/a.mov",
      "https://x/video",
    ]) {
      expect(classifyVideoAddress(bad)).toEqual({ kind: "unknown" });
    }
  });

  it("stores only the provider and the id for a YouTube or Vimeo link", async () => {
    const yt = await videoFromLink(
      null,
      {
        address: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5",
        title: " Tour ",
      },
      "video-1",
    );
    expect(yt).toEqual({
      ok: true,
      item: {
        id: "video-1",
        kind: "video",
        title: "Tour",
        source: { type: "youtube", videoId: "dQw4w9WgXcQ" },
      },
    });
    const vimeo = await videoFromLink(
      null,
      { address: "https://vimeo.com/123456", title: "V", licenceNote: "mine" },
      "video-2",
    );
    expect(vimeo.ok && videoItemSchema.safeParse(vimeo.item).success).toBe(
      true,
    );
  });

  it("keeps a direct file address and uploads its captions", async () => {
    const { fake } = host();
    const result = await videoFromLink(
      fake,
      {
        address: "https://cdn.example/a.webm",
        title: "T",
        captions: { file: file("c.vtt", "text/vtt"), language: "de" },
      },
      "video-3",
    );
    expect(result.ok && result.item).toMatchObject({
      source: {
        type: "url",
        url: "https://cdn.example/a.webm",
        mimeType: "video/webm",
      },
      captions: [{ language: "de" }],
    });
  });

  it("refuses an address that is neither, and captions with no way to upload", async () => {
    expect(
      await videoFromLink(
        null,
        { address: "https://x.example/page", title: "t" },
        "v",
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      await videoFromLink(
        null,
        {
          address: "https://x.example/a.mp4",
          title: "t",
          captions: { file: file("c.vtt", "text/vtt"), language: "en" },
        },
        "v",
      ),
    ).toMatchObject({ ok: false, reason: "signed-out" });
  });
});

// X.3i: after the files are sent, the server reads them back.
describe("verifying what was sent", () => {
  it("asks the server about every path that was sent, once, after the last send", async () => {
    const order: string[] = [];
    const verify = vi.fn(async (paths: string[]) => {
      order.push(`verify ${paths.join(",")}`);
      return { ok: true as const };
    });
    const { fake } = host({
      verify,
      send: vi.fn(async () => {
        order.push("send");
        return { ok: true };
      }),
    });
    const result = await uploadImage(
      fake,
      { file: file("Shop.jpg", "image/jpeg"), alt: "Shop" },
      "image-1",
    );
    expect(result.ok).toBe(true);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(order.at(-1)).toBe("verify org/x/0,org/x/1,org/x/2,org/x/3");
    expect(order.filter((o) => o === "send")).toHaveLength(4);
  });

  it.each(["content", "too-large", "failed"] as const)(
    "fails with %s when the server says the stored file is not right",
    async (reason) => {
      const { fake } = host({
        verify: vi.fn(async () => ({ ok: false as const, reason })),
      });
      expect(
        await uploadImage(
          fake,
          { file: file("a.jpg", "image/jpeg"), alt: "a" },
          "image-1",
        ),
      ).toMatchObject({ ok: false, reason });
      expect(
        await uploadVideo(
          fake,
          { file: file("a.mp4", "video/mp4"), title: "Clip" },
          "v1",
        ),
      ).toMatchObject({ ok: false, reason });
    },
  );

  it("fails when the check itself throws", async () => {
    const { fake } = host({
      verify: vi.fn(async () => {
        throw new Error("network");
      }),
    });
    expect(
      await uploadImage(
        fake,
        { file: file("a.jpg", "image/jpeg"), alt: "a" },
        "image-1",
      ),
    ).toMatchObject({ ok: false, reason: "failed" });
  });

  it("works with a host that has no check (the questionnaire's logo form)", async () => {
    const { fake } = host();
    expect(fake.verify).toBeUndefined();
    expect(
      (
        await uploadImage(
          fake,
          { file: file("a.jpg", "image/jpeg"), alt: "a" },
          "image-1",
        )
      ).ok,
    ).toBe(true);
  });
});
