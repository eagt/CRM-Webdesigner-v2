import { describe, expect, it } from "vitest";
import {
  newMediaId,
  updateMediaItem,
  updateSectionContent,
} from "@/editor/transforms";
import { siteSpecSchema, type ImageMedia, type SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// P4.4: attaching, replacing and describing media. Same rules as P4.2/P4.3:
// pure, parsed, input never mutated, refusals returned.

const studio = fixtureSpec("valid-studio");
const section = (spec: SiteSpec, id: string) =>
  spec.pages.flatMap((p) => p.sections).find((s) => s.id === id)!;
const content = (spec: SiteSpec, id: string) =>
  section(spec, id).content as Record<string, unknown>;

const newImage: ImageMedia = {
  id: "image-1",
  kind: "image",
  url: "http://127.0.0.1:54621/storage/v1/object/public/media/org/x/a/b.jpg",
  alt: "A new photo",
  width: 1200,
  height: 800,
};

describe("attaching media to a section", () => {
  const about = "sec_home_about";

  it("replaces the reference with a library item, and keeps section.media in step", () => {
    const aboutContent = content(studio, about);
    const result = updateSectionContent(studio, about, {
      ...aboutContent,
      visual: "img_work_2",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(content(result.spec, about).visual).toBe("img_work_2");
    expect(section(result.spec, about).media).toEqual(["img_work_2"]);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
  });

  it("adds a new item to the library in the same edit and uses it", () => {
    const frozen = structuredClone(studio);
    const result = updateSectionContent(
      studio,
      about,
      { ...content(studio, about), visual: newImage.id },
      { addMedia: newImage },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.mediaLibrary.at(-1)).toEqual(newImage);
    expect(result.spec.mediaLibrary).toHaveLength(
      studio.mediaLibrary.length + 1,
    );
    expect(section(result.spec, about).media).toEqual(["image-1"]);
    // Nothing else changed: the other sections are the same objects' values.
    for (const other of studio.pages.flatMap((p) => p.sections)) {
      if (other.id === about) continue;
      expect(section(result.spec, other.id)).toEqual(other);
    }
    expect(studio).toEqual(frozen);
  });

  it("removing the reference drops it from section.media", () => {
    const { visual: _visual, ...rest } = content(studio, about);
    void _visual;
    const result = updateSectionContent(studio, about, rest);
    expect(result.ok).toBe(true);
    if (result.ok) expect(section(result.spec, about).media).toEqual([]);
  });

  it("keeps the other media of the section (testimonials: avatar and video)", () => {
    const t = content(studio, "sec_home_testimonials") as {
      items: Record<string, unknown>[];
    };
    const items = t.items.map((item, i) =>
      i === 0 ? { ...item, avatar: "img_lena" } : item,
    );
    const result = updateSectionContent(studio, "sec_home_testimonials", {
      ...t,
      items,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const media = section(result.spec, "sec_home_testimonials").media;
    expect(media).toContain("img_lena");
    expect(media).toContain("vid_maya");
    expect(media).not.toContain("img_maya");
  });

  it("refuses an unknown id, and a video where an image is needed", () => {
    const unknown = updateSectionContent(studio, about, {
      ...content(studio, about),
      visual: "nope",
    });
    expect(unknown).toMatchObject({ ok: false, reason: "invalid" });
    const wrongKind = updateSectionContent(studio, "sec_home_features", {
      ...content(studio, "sec_home_features"),
      items: [
        {
          ...(content(studio, "sec_home_features").items as object[])[0],
          image: "vid_showreel",
        },
      ],
    });
    expect(wrongKind).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("a new item whose id is taken is refused (the spec needs unique ids)", () => {
    const result = updateSectionContent(
      studio,
      about,
      { ...content(studio, about), visual: "img_team" },
      { addMedia: { ...newImage, id: "img_team" } },
    );
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("an attach of an item already in use is not 'unchanged' only when the library changes", () => {
    const same = updateSectionContent(studio, about, content(studio, about));
    expect(same).toMatchObject({ ok: false, reason: "unchanged" });
  });
});

describe("newMediaId", () => {
  it("is the smallest unused id of the kind", () => {
    expect(newMediaId(studio, "image")).toBe("image-1");
    const withOne = {
      ...studio,
      mediaLibrary: [...studio.mediaLibrary, newImage],
    } as SiteSpec;
    expect(newMediaId(withOne, "image")).toBe("image-2");
    expect(newMediaId(withOne, "video")).toBe("video-1");
  });
});

describe("updateMediaItem", () => {
  it("changes alt text and the credit of an image everywhere it is used", () => {
    const frozen = structuredClone(studio);
    const result = updateMediaItem(studio, "img_team", {
      alt: "The studio team",
      licenceNote: "Photo by A. Smith, CC BY 4.0",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const item = result.spec.mediaLibrary.find((m) => m.id === "img_team")!;
    expect(item).toMatchObject({
      alt: "The studio team",
      licenceNote: "Photo by A. Smith, CC BY 4.0",
    });
    expect(studio).toEqual(frozen);
  });

  it("refuses an empty alt text or title", () => {
    expect(updateMediaItem(studio, "img_team", { alt: "" })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(
      updateMediaItem(studio, "vid_showreel", { title: "" }),
    ).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("removes the credit with undefined, edits a video's title and captions", () => {
    const withNote = updateMediaItem(studio, "img_team", { licenceNote: "x" });
    expect(withNote.ok).toBe(true);
    if (!withNote.ok) return;
    const cleared = updateMediaItem(withNote.spec, "img_team", {
      licenceNote: undefined,
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      expect(
        "licenceNote" in
          cleared.spec.mediaLibrary.find((m) => m.id === "img_team")!,
      ).toBe(false);
    }
    const video = updateMediaItem(studio, "vid_showreel", {
      title: "New title",
      captions: [{ language: "en", url: "/c.vtt" }],
    });
    expect(video.ok).toBe(true);
  });

  it("ignores a field that does not belong to the kind, and reports unchanged", () => {
    expect(updateMediaItem(studio, "img_team", { title: "t" })).toMatchObject({
      ok: false,
      reason: "unchanged",
    });
    expect(updateMediaItem(studio, "nope", { alt: "x" })).toMatchObject({
      ok: false,
      reason: "unknown-media",
    });
  });
});
