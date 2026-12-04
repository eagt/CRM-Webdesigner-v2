import { describe, expect, it } from "vitest";
import {
  addGalleryItem,
  moveGalleryItem,
  removeGalleryItem,
  setGalleryCaption,
} from "@/editor/gallery-transforms";
import type { MediaItem, SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// P8.2b: the items of a gallery, edited in the editor. Every result is the
// whole spec checked by `siteSpecSchema`.

const studio = fixtureSpec("valid-studio");
const items = (spec: SiteSpec, id = "gal_work") =>
  spec.galleries.find((g) => g.id === id)!.items;
const ok = <T extends { ok: boolean }>(result: T) => {
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
};

describe("gallery items", () => {
  it("adds an item from the library at the end, with no caption", () => {
    const next = ok(addGalleryItem(studio, "gal_work", "img_team")).spec;
    expect(items(next).at(-1)).toEqual({ mediaId: "img_team" });
    expect(items(next)).toHaveLength(items(studio).length + 1);
  });

  it("adds a new upload to the library and the gallery in one edit", () => {
    const upload: MediaItem = {
      id: "img_new",
      kind: "image",
      url: "https://images.example.com/new.jpg",
      alt: "A new photo",
      width: 800,
      height: 600,
    };
    const next = ok(addGalleryItem(studio, "gal_work", "img_new", upload)).spec;
    expect(next.mediaLibrary.at(-1)?.id).toBe("img_new");
    expect(items(next).at(-1)).toEqual({ mediaId: "img_new" });
  });

  it("refuses an unknown gallery or media id", () => {
    expect(addGalleryItem(studio, "gal_nope", "img_team")).toEqual({
      ok: false,
      reason: "unknown-gallery",
    });
    expect(addGalleryItem(studio, "gal_work", "img_nope")).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("sets and clears a caption (an empty caption is no caption)", () => {
    const set = ok(setGalleryCaption(studio, "gal_work", 1, "Poster")).spec;
    expect(items(set)[1]).toEqual({ mediaId: "img_work_2", caption: "Poster" });
    const cleared = ok(setGalleryCaption(set, "gal_work", 1, "  ")).spec;
    expect(items(cleared)[1]).toEqual({ mediaId: "img_work_2" });
    expect(setGalleryCaption(cleared, "gal_work", 1, "")).toEqual({
      ok: false,
      reason: "unchanged",
    });
    expect(setGalleryCaption(studio, "gal_work", 9, "x")).toEqual({
      ok: false,
      reason: "out-of-range",
    });
  });

  it("moves an item, and refuses a move past either end", () => {
    const next = ok(moveGalleryItem(studio, "gal_work", 0, 2)).spec;
    expect(items(next).map((i) => i.mediaId)).toEqual([
      "img_work_2",
      "vid_showreel",
      "img_work_1",
      "img_work_3",
    ]);
    expect(moveGalleryItem(studio, "gal_work", 0, -1)).toEqual({
      ok: false,
      reason: "out-of-range",
    });
    expect(moveGalleryItem(studio, "gal_work", 3, 4)).toEqual({
      ok: false,
      reason: "out-of-range",
    });
  });

  it("removes an item and keeps the media in the library", () => {
    const next = ok(removeGalleryItem(studio, "gal_work", 0)).spec;
    expect(items(next).map((i) => i.mediaId)).not.toContain("img_work_1");
    expect(next.mediaLibrary.some((m) => m.id === "img_work_1")).toBe(true);
  });
});
