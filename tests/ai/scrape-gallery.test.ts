import { describe, expect, it } from "vitest";
import {
  attachImportedMedia,
  carryOverTeamWork,
  IMPORTED_GALLERY_ID,
  pictureTargets,
  planScrapedSite,
  SCRAPE_LIMITS,
  scrapedContentSchema,
  scrapeUserPrompt,
  targetText,
  type ImportedImage,
} from "@/ai";
import { sectionLabel } from "@/crm/generation/strings";
import { renderSiteHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { DEFAULT_TEMPLATE, siteSpecSchema, type SiteSpec } from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import {
  body,
  siteOf,
  STUDIO,
  studioMapped,
  studioSite,
} from "./scrape-helpers";

// P8.6c: a gallery from the source's pictures. Code makes the section and its
// `galleries[]` entry; the picture import (P7.4) fills the entry. The AI
// writes the heading only. Synthetic site and answer; no network.

const ROOM = `${STUDIO}/img/room.jpg`;
const CLASS = `${STUDIO}/img/class.jpg`;
const TEA = `${STUDIO}/img/tea.jpg`;

const galleryOf = (spec: SiteSpec) =>
  spec.pages.flatMap((page) => page.sections).find((s) => s.type === "gallery");

const stored = (src: string, alt: string, targets: ImportedImage["targets"]) =>
  ({
    src,
    url: `https://db.example/media/${src.split("/").pop()}`,
    width: 800,
    height: 600,
    alt,
    targets,
  }) satisfies ImportedImage;

describe("the plan", () => {
  it("finds a gallery page and keeps its pictures, in order; the gallery keeps its page (P8.7)", () => {
    const plan = planScrapedSite(studioSite());
    expect(plan.pages.find((p) => p.slug === "gallery")?.slots).toEqual([
      "gallery",
    ]);
    expect(plan.pictures.gallery).toEqual([
      { src: ROOM, alt: "The room in the morning" },
      { src: CLASS, alt: "A Hatha class" },
      { src: TEA, alt: "" },
    ]);
    expect(DEFAULT_TEMPLATE.variants.gallery).toBe("grid");
    expect(DEFAULT_TEMPLATE.sectionOrder.home).toContain("gallery");
  });

  it("finds a gallery by a heading on home too, and caps its pictures", () => {
    const images = Array.from(
      { length: SCRAPE_LIMITS.galleryPictures + 5 },
      (_, i) => `<img src="/p${i}.jpg" alt="Work ${i}">`,
    ).join("");
    const plan = planScrapedSite(
      siteOf({
        "/": body(
          `<main><h1>Joinery</h1><p>Kitchens and stairs.</p><h2>Our work</h2>${images}</main>`,
        ),
      }),
    );
    expect(plan.slots).toContain("gallery");
    expect(plan.pictures.gallery).toHaveLength(SCRAPE_LIMITS.galleryPictures);
  });

  it("makes no gallery from fewer than two pictures, and says so", () => {
    const plan = planScrapedSite(
      siteOf({
        "/": body(`<main><h1>Joinery</h1><p>Kitchens.</p>
          <h2>Gallery</h2><img src="/one.jpg" alt="A stair"></main>`),
      }),
    );
    expect(plan.slots).not.toContain("gallery");
    expect(plan.warnings).toContain(
      "The old site's gallery has fewer than two pictures, so the new site has no gallery.",
    );
  });
});

describe("the answer and the prompt", () => {
  const plan = planScrapedSite(studioSite());

  it("asks for the gallery's heading only, never a picture or an address", () => {
    const schema = scrapedContentSchema(plan);
    const answer = structuredClone(
      loadClaudeFixture("scrape-mapping-studio").response.toolUses![0]!.input,
    ) as { gallery: Record<string, unknown> };
    expect(schema.safeParse(answer).success).toBe(true);
    answer.gallery.images = [ROOM];
    expect(schema.safeParse(answer).success).toBe(false);
    const prompt = scrapeUserPrompt(plan);
    expect(prompt).toMatch(/^- gallery[ :]/m);
    expect(prompt).not.toContain("room.jpg");
  });
});

describe("the spec before the pictures arrive", () => {
  it("has a gallery section pointing at a new, empty galleries[] entry, and the pictures for P7.4", () => {
    const { spec, pictures } = studioMapped();
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
    expect(galleryOf(spec)).toMatchObject({
      id: "sec_gallery_gallery",
      variant: "grid",
      content: {
        heading: "The studio through the year",
        galleryId: IMPORTED_GALLERY_ID,
      },
      media: [],
    });
    expect(spec.galleries).toEqual([{ id: IMPORTED_GALLERY_ID, items: [] }]);
    expect(
      pictures.find((p) => p.sectionId === "sec_gallery_gallery")?.images,
    ).toHaveLength(3);
  });
});

describe("the picture import fills the gallery", () => {
  it("makes one target per gallery picture, after the hero and about ones", () => {
    const { spec, pictures, logo } = studioMapped();
    const targets = pictureTargets(spec, pictures, logo);
    const gallery = targets.filter((t) => t.target.kind === "gallery");
    expect(gallery.map((t) => t.images.map((i) => i.src))).toEqual([
      [ROOM],
      [CLASS],
      [TEA],
    ]);
    expect(gallery[0]?.target).toEqual({
      kind: "gallery",
      sectionId: "sec_gallery_gallery",
    });
  });

  it("gives the gallery's heading as the context for alt text", () => {
    const { spec } = studioMapped();
    expect(
      targetText(spec, { kind: "gallery", sectionId: "sec_gallery_gallery" }),
    ).toEqual({ section: "gallery", heading: "The studio through the year" });
  });

  it("adds each stored picture to the library and to the gallery, in order, with unique ids", () => {
    const { spec } = studioMapped();
    const target = {
      kind: "gallery",
      sectionId: "sec_gallery_gallery",
    } as const;
    const result = attachImportedMedia(spec, [
      stored(ROOM, "The room in the morning", [target]),
      stored(CLASS, "A Hatha class", [target]),
    ]);
    expect(result.ids).toEqual([
      "img_gallery_gallery",
      "img_gallery_gallery_2",
    ]);
    expect(result.spec.galleries).toEqual([
      {
        id: IMPORTED_GALLERY_ID,
        items: [
          { mediaId: "img_gallery_gallery" },
          { mediaId: "img_gallery_gallery_2" },
        ],
      },
    ]);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
    const html =
      renderSiteHtml(result.spec, {
        sectionCss: readSectionCss(),
        links: "root",
        fonts: "none",
      })[0]?.html ?? "";
    expect(html).toContain('alt="A Hatha class"');
  });

  it("removes the gallery section and its entry when no picture could be stored; the spec stays valid", () => {
    const { spec } = studioMapped();
    const result = attachImportedMedia(spec, []);
    expect(galleryOf(result.spec)).toBeUndefined();
    expect(result.spec.galleries).toEqual([]);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
  });

  it("leaves a gallery the team made alone, even when it is empty", () => {
    const { spec } = studioMapped();
    const next = structuredClone(spec);
    next.galleries.push({ id: "gallery-1", items: [] });
    next.pages[0]!.sections.splice(1, 0, {
      id: "gallery-1",
      type: "gallery",
      variant: "grid",
      content: { galleryId: "gallery-1" },
      media: [],
      visible: true,
    });
    const result = attachImportedMedia(siteSpecSchema.parse(next), []);
    expect(result.spec.galleries.map((g) => g.id)).toEqual(["gallery-1"]);
  });
});

describe("Import Again (P7.11) with a gallery", () => {
  function imported(): SiteSpec {
    const { spec } = studioMapped();
    const target = {
      kind: "gallery",
      sectionId: "sec_gallery_gallery",
    } as const;
    return attachImportedMedia(spec, [
      stored(ROOM, "The room in the morning", [target]),
      stored(CLASS, "A Hatha class", [target]),
    ]).spec;
  }

  it("keeps the stored gallery and its pictures; the heading is new", () => {
    const fresh = structuredClone(studioMapped().spec);
    const section = galleryOf(fresh)!;
    if (section.type === "gallery") section.content.heading = "Our room";
    const { spec } = carryOverTeamWork(imported(), fresh);
    const gallery = galleryOf(spec)!;
    expect(gallery.type === "gallery" && gallery.content).toEqual({
      heading: "Our room",
      galleryId: IMPORTED_GALLERY_ID,
    });
    expect(spec.galleries[0]?.items).toHaveLength(2);
  });

  it("adds no gallery when the stored site has none to point at (no pictures are copied again)", () => {
    const first = attachImportedMedia(studioMapped().spec, []).spec;
    const { spec } = carryOverTeamWork(first, studioMapped().spec);
    expect(galleryOf(spec)).toBeUndefined();
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it("calls it the gallery on the import screens", () => {
    expect(sectionLabel("gallery")).toBe("gallery");
  });
});
