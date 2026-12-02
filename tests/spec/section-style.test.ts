import { describe, expect, it } from "vitest";
import {
  diffSpecs,
  SECTION_BODY_SIZES,
  SECTION_HEADING_SIZES,
  sectionSchema,
  sectionStyleSchema,
  sectionTypes,
  siteSpecSchema,
} from "@/spec";
import { example, specWithSection } from "./section-examples";

// P3.16: a section can have its own look: colours, fonts and sizes, each
// optional, all from the same choices the whole-site design uses.

const FULL = {
  backgroundColor: "#0b1f2a",
  textColor: "#f5f9fb",
  buttonColor: "#ffb703",
  headingFont: { family: "Lora", source: "google" },
  bodyFont: { family: "Inter", source: "google" },
  headingSize: "3xl",
  bodySize: "lg",
};

describe("sectionStyleSchema", () => {
  it("takes every part, and any part alone", () => {
    expect(sectionStyleSchema.safeParse(FULL).success).toBe(true);
    for (const [key, value] of Object.entries(FULL)) {
      expect(sectionStyleSchema.safeParse({ [key]: value }).success, key).toBe(
        true,
      );
    }
  });

  it("refuses an empty style (no style is the missing key)", () => {
    expect(sectionStyleSchema.safeParse({}).success).toBe(false);
  });

  it("refuses anything that is not a choice: raw CSS, unknown keys, bad colours", () => {
    for (const bad of [
      { ...FULL, extra: 1 },
      { backgroundColor: "red" },
      { backgroundColor: "#fff" },
      { textColor: "url(javascript:alert(1))" },
      { buttonColor: "#12345g" },
      { headingSize: "huge" },
      { headingSize: "base" },
      { bodySize: "4xl" },
      { headingFont: { family: "Papyrus", source: "google" } },
      { headingFont: { family: "Lora", source: "upload" } },
      { headingFont: { family: 'Lora"; } body { x', source: "google" } },
      { bodyFont: "Lora" },
    ]) {
      expect(
        sectionStyleSchema.safeParse(bad).success,
        JSON.stringify(bad),
      ).toBe(false);
    }
  });

  it("offers the sizes of the site's own type scale", () => {
    expect([...SECTION_HEADING_SIZES]).toEqual([
      "lg",
      "xl",
      "2xl",
      "3xl",
      "4xl",
    ]);
    expect([...SECTION_BODY_SIZES]).toEqual(["sm", "base", "lg", "xl"]);
  });
});

describe("a section with a style", () => {
  it("is accepted by every section type, and a section without one is as valid as before", () => {
    for (const type of sectionTypes) {
      const plain = example(type);
      expect(sectionSchema.safeParse(plain).success, `${type} plain`).toBe(
        true,
      );
      expect(
        sectionSchema.safeParse({ ...plain, style: FULL }).success,
        `${type} styled`,
      ).toBe(true);
    }
  });

  it("is refused inside a whole spec when the style is not valid", () => {
    const section = { ...example("hero"), style: { backgroundColor: "red" } };
    expect(siteSpecSchema.safeParse(specWithSection(section)).success).toBe(
      false,
    );
    const ok = { ...example("hero"), style: FULL };
    expect(siteSpecSchema.safeParse(specWithSection(ok)).success).toBe(true);
  });
});

describe("the history of a style change", () => {
  it("shows up in the diff of two versions, so the history says something changed", () => {
    const before = siteSpecSchema.parse(specWithSection(example("hero")));
    const after = siteSpecSchema.parse(
      specWithSection({ ...example("hero"), style: { headingSize: "4xl" } }),
    );
    expect(JSON.stringify(diffSpecs(before, after))).toContain("headingSize");
    expect(JSON.stringify(diffSpecs(after, before))).toContain("headingSize");
    expect(JSON.stringify(diffSpecs(after, after))).not.toContain(
      "headingSize",
    );
  });
});
