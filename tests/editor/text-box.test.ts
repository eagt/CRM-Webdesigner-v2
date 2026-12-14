import { describe, expect, it } from "vitest";
import {
  applyBoxPatch,
  dragPatch,
  snapSpace,
  snapWidth,
} from "@/editor/text-box";
import { setTextBoxes } from "@/editor/transforms";
import { siteSpecSchema } from "@/spec";
import { example, specWithSection } from "../spec/section-examples";

describe("snapWidth and snapSpace", () => {
  it("snaps a width to 5 percent steps between 20 and 100", () => {
    expect(snapWidth(62)).toBe(60);
    expect(snapWidth(63)).toBe(65);
    expect(snapWidth(3)).toBe(20);
    expect(snapWidth(180)).toBe(100);
  });

  it("snaps a space to the nearest step of the spacing scale, none for the smallest pull", () => {
    expect(snapSpace(15)).toBe(16);
    expect(snapSpace(40)).toBe(32);
    expect(snapSpace(500)).toBe(96);
    expect(snapSpace(1)).toBeUndefined();
    expect(snapSpace(-1)).toBeUndefined();
  });

  it("snaps a pull the other way to a negative step, down to -48 and no further", () => {
    expect(snapSpace(-15)).toBe(-16);
    expect(snapSpace(-30)).toBe(-32);
    expect(snapSpace(-4)).toBe(-4);
    expect(snapSpace(-60)).toBe(-48);
    expect(snapSpace(-500)).toBe(-48);
  });
});

describe("applyBoxPatch", () => {
  it("adds, changes and takes away parts; an empty box is gone", () => {
    expect(applyBoxPatch(undefined, { width: 60 })).toEqual({ width: 60 });
    expect(applyBoxPatch({ width: 60 }, { above: 16 })).toEqual({
      width: 60,
      above: 16,
    });
    expect(
      applyBoxPatch({ width: 60, above: 16 }, { above: undefined }),
    ).toEqual({ width: 60 });
    expect(applyBoxPatch({ width: 60 }, { width: undefined })).toBeUndefined();
  });

  it("treats full width as no width", () => {
    expect(applyBoxPatch({ width: 60, below: 8 }, { width: 100 })).toEqual({
      below: 8,
    });
  });
});

describe("dragPatch", () => {
  const base = {
    startWidthPx: 400,
    containerPx: 800,
    startAbove: undefined,
    startBelow: undefined,
  };

  it("the right edge changes the width as a share of the container", () => {
    expect(dragPatch({ ...base, edge: "right", dx: 200, dy: 0 })).toEqual({
      width: 75,
    });
    expect(dragPatch({ ...base, edge: "right", dx: -200, dy: 0 })).toEqual({
      width: 25,
    });
  });

  it("the left edge does the opposite way round", () => {
    expect(dragPatch({ ...base, edge: "left", dx: -200, dy: 0 })).toEqual({
      width: 75,
    });
  });

  it("never goes under the least width or over the whole", () => {
    expect(dragPatch({ ...base, edge: "right", dx: -399, dy: 0 })).toEqual({
      width: 20,
    });
    expect(dragPatch({ ...base, edge: "right", dx: 5000, dy: 0 })).toEqual({
      width: 100,
    });
  });

  it("the bottom edge changes the space below, the top edge the space above", () => {
    expect(dragPatch({ ...base, edge: "bottom", dx: 0, dy: 30 })).toEqual({
      below: 32,
    });
    expect(
      dragPatch({ ...base, edge: "top", dx: 0, dy: -20, startAbove: 8 }),
    ).toEqual({ above: 24 });
    // A pull to about nothing takes the space away.
    expect(
      dragPatch({ ...base, edge: "bottom", dx: 0, dy: -16, startBelow: 16 }),
    ).toEqual({ below: undefined });
  });
});

describe("dragPatch with negative space", () => {
  const base = {
    startWidthPx: 400,
    containerPx: 800,
    startAbove: undefined,
    startBelow: undefined,
  };

  it("pulling the top edge up adds space above; pushing it down past none pulls the text up", () => {
    expect(dragPatch({ ...base, edge: "top", dx: 0, dy: -20 })).toEqual({
      above: 16,
    });
    expect(dragPatch({ ...base, edge: "top", dx: 0, dy: 30 })).toEqual({
      above: -32,
    });
    expect(
      dragPatch({ ...base, edge: "top", dx: 0, dy: 100, startAbove: 16 }),
    ).toEqual({ above: -48 });
  });

  it("pulling the bottom edge up pulls the next text closer", () => {
    expect(dragPatch({ ...base, edge: "bottom", dx: 0, dy: -16 })).toEqual({
      below: -16,
    });
    expect(
      dragPatch({ ...base, edge: "bottom", dx: 0, dy: -40, startBelow: 16 }),
    ).toEqual({ below: -24 });
  });

  it("a drag on the top or bottom edge never carries a width, however the pointer moves sideways", () => {
    for (const edge of ["top", "bottom"] as const) {
      const patch = dragPatch({ ...base, edge, dx: 300, dy: -20 });
      expect(Object.keys(patch)).toEqual([edge === "top" ? "above" : "below"]);
    }
  });
});

describe("setTextBoxes", () => {
  const spec = siteSpecSchema.parse(specWithSection(example("hero")));
  const id = spec.pages[0].sections[0]!.id;

  it("sets and removes the section's boxes, parsed with the schema", () => {
    const set = setTextBoxes(spec, id, { heading: { width: 60 } });
    expect(set.ok && set.spec.pages[0].sections[0]!.textBoxes).toEqual({
      heading: { width: 60 },
    });
    if (!set.ok) throw new Error("no");
    const cleared = setTextBoxes(set.spec, id, undefined);
    expect(
      cleared.ok && "textBoxes" in cleared.spec.pages[0].sections[0]!,
    ).toBe(false);
    expect(setTextBoxes(spec, id, undefined)).toMatchObject({
      ok: false,
      reason: "unchanged",
    });
    expect(setTextBoxes(spec, id, { heading: {} })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(
      setTextBoxes(spec, "nope", { heading: { width: 60 } }),
    ).toMatchObject({
      ok: false,
      reason: "unknown-section",
    });
  });
});
