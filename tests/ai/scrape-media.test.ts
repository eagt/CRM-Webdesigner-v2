import { describe, expect, it } from "vitest";
import {
  attachImportedMedia,
  IMPORTED_FROM_SOURCE,
  importedLicenceNote,
  pictureTargets,
  targetText,
  type ImportedImage,
} from "@/ai";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import { bakeryMapped, ORIGIN } from "./scrape-helpers";

// P7.4: imported pictures placed in the spec. Pure. Ids, licence notes and
// which slot a picture fills come from code; the result is always a valid spec.

const STORE = "https://store.example/storage/v1/object/public/media/org/x";

function image(
  src: string,
  targets: ImportedImage["targets"],
  extra: Partial<ImportedImage> = {},
): ImportedImage {
  return {
    src,
    url: `${STORE}/${targets.length}.jpg`,
    width: 1600,
    height: 900,
    alt: "A loaf",
    targets,
    ...extra,
  };
}

const sectionOf = (spec: SiteSpec, id: string) =>
  spec.pages.flatMap((p) => p.sections).find((s) => s.id === id)!;

describe("pictureTargets", () => {
  it("lists the logo, then each hero and about section with its pictures, in the order P7.3 gave", () => {
    const { spec, pictures, logo } = bakeryMapped();
    const targets = pictureTargets(spec, pictures, logo);
    expect(targets.map((t) => t.target)).toEqual([
      { kind: "logo" },
      { kind: "section", sectionId: "sec_home_hero" },
      { kind: "section", sectionId: "sec_about_about" },
    ]);
    expect(targets[0]!.images).toEqual([
      { src: `${ORIGIN}/img/logo.png`, alt: "Fennel & Flour logo" },
    ]);
    expect(targets[1]!.images[0]!.src).toBe(`${ORIGIN}/img/loaf.jpg`);
  });

  it("leaves out sections with no visual slot, sections not in the spec, and a missing logo", () => {
    const { spec } = bakeryMapped();
    const targets = pictureTargets(
      spec,
      [
        {
          sectionId: "sec_menu_services",
          images: [{ src: `${ORIGIN}/a.jpg`, alt: "" }],
        },
        {
          sectionId: "sec_nowhere_hero",
          images: [{ src: `${ORIGIN}/b.jpg`, alt: "" }],
        },
        { sectionId: "sec_home_hero", images: [] },
      ],
      null,
    );
    expect(targets).toEqual([]);
  });

  it("leaves out a slot that already has a picture", () => {
    const { spec, pictures, logo } = bakeryMapped();
    const filled = attachImportedMedia(spec, [
      image("https://a.example/x.jpg", [
        { kind: "logo" },
        { kind: "section", sectionId: "sec_home_hero" },
      ]),
    ]).spec;
    expect(pictureTargets(filled, pictures, logo).map((t) => t.target)).toEqual(
      [{ kind: "section", sectionId: "sec_about_about" }],
    );
  });
});

describe("targetText", () => {
  it("gives the section's type, heading and text, for alt text context", () => {
    const { spec } = bakeryMapped();
    expect(
      targetText(spec, { kind: "section", sectionId: "sec_home_hero" }),
    ).toMatchObject({
      section: "hero",
      heading: "Bread worth getting up for",
    });
    expect(
      targetText(spec, { kind: "section", sectionId: "sec_about_about" }).text,
    ).toContain("2014");
    expect(targetText(spec, { kind: "logo" })).toEqual({
      section: "logo",
      heading: "Fennel & Flour",
    });
  });
});

describe("attachImportedMedia", () => {
  it("adds library items with the licence note and the source address, and fills the hero, the about and the logo", () => {
    const { spec } = bakeryMapped();
    const result = attachImportedMedia(spec, [
      image(`${ORIGIN}/img/logo.png`, [{ kind: "logo" }], {
        alt: "Fennel & Flour",
        width: 240,
        height: 80,
      }),
      image(`${ORIGIN}/img/loaf.jpg`, [
        { kind: "section", sectionId: "sec_home_hero" },
      ]),
      image(
        `${ORIGIN}/img/oven.jpg`,
        [{ kind: "section", sectionId: "sec_about_about" }],
        { alt: "The oven" },
      ),
    ]);
    expect(siteSpecSchema.parse(result.spec)).toEqual(result.spec);
    expect(result.ids).toEqual([
      "img_logo",
      "img_home_hero",
      "img_about_about",
    ]);
    expect(result.spec.mediaLibrary).toEqual([
      {
        id: "img_logo",
        kind: "image",
        url: `${STORE}/1.jpg`,
        alt: "Fennel & Flour",
        width: 240,
        height: 80,
        licenceNote: `Imported from source: ${ORIGIN}/img/logo.png`,
      },
      expect.objectContaining({
        id: "img_home_hero",
        licenceNote: `${IMPORTED_FROM_SOURCE}: ${ORIGIN}/img/loaf.jpg`,
      }),
      expect.objectContaining({ id: "img_about_about", alt: "The oven" }),
    ]);
    expect(result.spec.meta.logo).toBe("img_logo");
    const hero = sectionOf(result.spec, "sec_home_hero");
    expect(hero.content).toMatchObject({ visual: "img_home_hero" });
    expect(hero.media).toEqual(["img_home_hero"]);
    expect(sectionOf(result.spec, "sec_about_about").content).toMatchObject({
      visual: "img_about_about",
    });
  });

  it("writes the licence note as the constant and the address", () => {
    expect(IMPORTED_FROM_SOURCE).toBe("Imported from source");
    expect(importedLicenceNote("https://a.example/x.png")).toBe(
      "Imported from source: https://a.example/x.png",
    );
  });

  it("adds one item for a picture used twice, and both slots point at it", () => {
    const { spec } = bakeryMapped();
    const result = attachImportedMedia(spec, [
      image(`${ORIGIN}/img/loaf.jpg`, [
        { kind: "section", sectionId: "sec_home_hero" },
        { kind: "section", sectionId: "sec_about_about" },
      ]),
    ]);
    expect(result.spec.mediaLibrary).toHaveLength(1);
    expect(sectionOf(result.spec, "sec_about_about").content).toMatchObject({
      visual: "img_home_hero",
    });
  });

  it("makes ids in code: never from the address or the alt text, unique against the library", () => {
    const { spec } = bakeryMapped();
    const first = attachImportedMedia(spec, [
      image(`${ORIGIN}/img/"><script>.jpg`, [{ kind: "logo" }], {
        alt: "img_logo",
      }),
    ]).spec;
    const withOld = { ...first, meta: { ...first.meta, logo: undefined } };
    const second = attachImportedMedia(siteSpecSchema.parse(withOld), [
      image(`${ORIGIN}/img/b.png`, [{ kind: "logo" }]),
    ]);
    expect(second.ids).toEqual(["img_logo_2"]);
    expect(second.spec.meta.logo).toBe("img_logo_2");
  });

  it("leaves the input as it was, and returns the same spec for no pictures", () => {
    const { spec } = bakeryMapped();
    const before = structuredClone(spec);
    attachImportedMedia(spec, [
      image(`${ORIGIN}/img/loaf.jpg`, [
        { kind: "section", sectionId: "sec_home_hero" },
      ]),
    ]);
    expect(spec).toEqual(before);
    expect(attachImportedMedia(spec, []).spec).toEqual(before);
  });

  it("refuses an item the spec would refuse (no alt text, a target that is not there)", () => {
    const { spec } = bakeryMapped();
    expect(() =>
      attachImportedMedia(spec, [
        image("https://a.example/x.png", [{ kind: "logo" }], { alt: "" }),
      ]),
    ).toThrow();
    expect(() =>
      attachImportedMedia(spec, [
        image("https://a.example/x.png", [
          { kind: "section", sectionId: "sec_menu_services" },
        ]),
      ]),
    ).toThrow(/visual/);
  });
});
