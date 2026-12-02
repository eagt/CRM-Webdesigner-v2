import { describe, expect, it, vi } from "vitest";
import { makeLogoIcon } from "@/editor/logo-icon";
import type { MediaHost } from "@/editor/media-types";
import type { MediaItem } from "@/spec";

// P3.19: the square tab-icon copy made from the logo, with fakes for the
// browser (fetch, canvas) and for storage.

const logo: MediaItem = {
  id: "logo",
  kind: "image",
  url: "https://files.example/logo.png",
  alt: "Studio North logo",
  width: 640,
  height: 200,
};
const png = new File(["x"], "logo.png", { type: "image/png" });
const square = new File(["y"], "icon.png", { type: "image/png" });

const host = (over: Partial<MediaHost> = {}): MediaHost => ({
  maxUploadBytes: 5_000_000,
  usedBytes: 0,
  prepare: vi.fn(async (r) => ({
    ok: true as const,
    limitBytes: 5_000_000,
    uploads: r.files.map(() => ({
      path: "p",
      signedUrl: "https://signed.test/u",
      publicUrl: "https://files.example/icon.png",
    })),
  })),
  send: vi.fn(async () => ({ ok: true })),
  readImage: vi.fn(),
  resize: vi.fn(),
  ...over,
});

describe("makeLogoIcon", () => {
  it("fetches the logo, makes a 192px square, uploads it and returns a library item", async () => {
    const h = host();
    const makeIcon = vi.fn(async () => square);
    const result = await makeLogoIcon(h, logo, "icon-1", {
      fetchFile: async () => png,
      makeIcon,
    });
    expect(makeIcon).toHaveBeenCalledWith(png, 192);
    expect(h.send).toHaveBeenCalledWith("https://signed.test/u", square);
    expect(result).toEqual({
      ok: true,
      item: {
        id: "icon-1",
        kind: "image",
        url: "https://files.example/icon.png",
        alt: "Studio North logo",
        width: 192,
        height: 192,
      },
    });
  });

  it("fails quietly when the logo cannot be fetched, the copy cannot be made, or storage refuses", async () => {
    const tools = { fetchFile: async () => png, makeIcon: async () => square };
    expect(
      (
        await makeLogoIcon(host(), logo, "i", {
          ...tools,
          fetchFile: async () => null,
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await makeLogoIcon(host(), logo, "i", {
          ...tools,
          makeIcon: async () => null,
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await makeLogoIcon(
          host({
            prepare: async () =>
              ({ ok: false, reason: "storage-full" }) as never,
          }),
          logo,
          "i",
          tools,
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await makeLogoIcon(
          host({ send: async () => ({ ok: false }) }),
          logo,
          "i",
          tools,
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await makeLogoIcon(host(), logo, "i", {
          ...tools,
          fetchFile: async () => {
            throw new Error("cors");
          },
        })
      ).ok,
    ).toBe(false);
  });

  it("does nothing for a video", async () => {
    const video: MediaItem = {
      id: "v",
      kind: "video",
      title: "t",
      source: { type: "embed", provider: "youtube", url: "https://youtu.be/x" },
    } as never;
    expect((await makeLogoIcon(host(), video, "i")).ok).toBe(false);
  });
});
