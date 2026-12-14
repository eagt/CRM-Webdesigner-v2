import { describe, expect, it } from "vitest";
import { sectionSchema, textBoxesSchema, textBoxSchema } from "@/spec";
import { example } from "./section-examples";

// X.17: the box of a text: its width as a share of the space it sits in, and
// the space above and below it (steps of the spacing scale).

describe("textBoxSchema", () => {
  it("takes each part alone and all together", () => {
    for (const ok of [
      { width: 60 },
      { above: 16 },
      { below: 96 },
      { width: 20, above: 4, below: 8 },
      { width: 100, below: 48 },
      { above: -4 },
      { above: -48 },
      { below: -16 },
      { width: 60, above: -24, below: -8 },
    ]) {
      expect(textBoxSchema.safeParse(ok).success, JSON.stringify(ok)).toBe(
        true,
      );
    }
  });

  it("refuses an empty box, a width outside 20 to 100, and a space off the scale", () => {
    for (const bad of [
      {},
      { width: 19 },
      { width: 101 },
      { width: 50.5 },
      { width: 62 },
      { above: 10 },
      { below: 0 },
      { above: -2 },
      { above: -64 },
      { below: -96 },
      { below: -10 },
      { height: 20 },
      { width: "60" },
    ]) {
      expect(textBoxSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(
        false,
      );
    }
  });
});

describe("textBoxesSchema and a section's textBoxes", () => {
  it("is keyed by the path of the text, like textStyles", () => {
    expect(textBoxesSchema.safeParse({ heading: { width: 50 } }).success).toBe(
      true,
    );
    expect(
      textBoxesSchema.safeParse({ "items.0.title": { above: 8 } }).success,
    ).toBe(true);
    expect(
      textBoxesSchema.safeParse({ "bad path!": { width: 50 } }).success,
    ).toBe(false);
  });

  it("is optional on every section; a section without it is as before", () => {
    const section = example("hero");
    expect(sectionSchema.safeParse(section).success).toBe(true);
    expect(
      sectionSchema.safeParse({
        ...section,
        textBoxes: { heading: { width: 60 } },
      }).success,
    ).toBe(true);
    expect(
      sectionSchema.safeParse({ ...section, textBoxes: { heading: {} } })
        .success,
    ).toBe(false);
  });
});
