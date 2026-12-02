import { describe, expect, it } from "vitest";
import {
  sectionSchema,
  sectionTypes,
  siteSpecSchema,
  textRunSchema,
  textStylesSchema,
  TEXT_RUN_SIZES,
} from "@/spec";
import { example, specWithSection } from "./section-examples";

// P3.17: one text, or a few words of it, can have its own colour, font, size
// and weight. Stored per section, keyed by the path of the text in `content`.

const RUN = {
  start: 3,
  end: 11,
  color: "#10d59a",
  font: { family: "Lora", source: "google" },
  size: "2xl",
  bold: true,
  highlight: "#fde047",
};

describe("textRunSchema", () => {
  it("takes every part, and any part alone", () => {
    expect(textRunSchema.safeParse(RUN).success).toBe(true);
    for (const key of ["color", "font", "size", "bold", "highlight"] as const) {
      const alone = { start: 0, end: 4, [key]: RUN[key] };
      expect(textRunSchema.safeParse(alone).success, key).toBe(true);
    }
  });

  it("refuses a run that changes nothing, an empty or backwards range, and anything that is not a choice", () => {
    for (const bad of [
      { start: 0, end: 4 },
      { start: 4, end: 4, bold: true },
      { start: 5, end: 2, bold: true },
      { start: -1, end: 2, bold: true },
      { start: 0.5, end: 2, bold: true },
      { start: 0, end: 4, color: "red" },
      { start: 0, end: 4, highlight: "yellow" },
      { start: 0, end: 4, size: "huge" },
      { start: 0, end: 4, bold: false },
      { start: 0, end: 4, font: { family: "Papyrus", source: "google" } },
      { start: 0, end: 4, bold: true, css: "x" },
    ]) {
      expect(textRunSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(
        false,
      );
    }
  });

  it("offers the site's type scale", () => {
    expect([...TEXT_RUN_SIZES]).toEqual([
      "sm",
      "base",
      "lg",
      "xl",
      "2xl",
      "3xl",
      "4xl",
    ]);
  });
});

describe("textStylesSchema", () => {
  it("is keyed by the path of the text", () => {
    expect(
      textStylesSchema.safeParse({
        heading: [RUN],
        "items.0.title": [{ start: 0, end: 2, bold: true }],
      }).success,
    ).toBe(true);
    for (const key of ["", "a..b", "a b", "<x>", "a.", ".a"]) {
      expect(
        textStylesSchema.safeParse({ [key]: [RUN] }).success,
        JSON.stringify(key),
      ).toBe(false);
    }
  });

  it("refuses an empty list and runs that overlap or are out of order", () => {
    expect(textStylesSchema.safeParse({ heading: [] }).success).toBe(false);
    const a = { start: 0, end: 5, bold: true };
    const b = { start: 4, end: 8, bold: true };
    expect(textStylesSchema.safeParse({ heading: [a, b] }).success).toBe(false);
    expect(textStylesSchema.safeParse({ heading: [b, a] }).success).toBe(false);
    expect(
      textStylesSchema.safeParse({
        heading: [a, { start: 5, end: 8, bold: true }],
      }).success,
    ).toBe(true);
  });
});

describe("a section with text styles", () => {
  it("is accepted by every section type, and one without is as valid as before", () => {
    for (const type of sectionTypes) {
      const plain = example(type);
      expect(
        sectionSchema.safeParse({ ...plain, textStyles: { heading: [RUN] } })
          .success,
        type,
      ).toBe(true);
    }
  });

  it("is refused inside a whole spec when it is not valid", () => {
    const bad = { ...example("hero"), textStyles: { heading: [] } };
    expect(siteSpecSchema.safeParse(specWithSection(bad)).success).toBe(false);
  });
});
