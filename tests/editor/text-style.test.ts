import { describe, expect, it } from "vitest";
import {
  applyRunPatch,
  reconcileTextStyles,
  runsAt,
} from "@/editor/text-style";
import { setTextStyles } from "@/editor/transforms";
import type { TextRun } from "@/spec";
import { example, specWithSection } from "../spec/section-examples";
import { siteSpecSchema } from "@/spec";

const bold = (start: number, end: number): TextRun => ({
  start,
  end,
  bold: true,
});

describe("applyRunPatch", () => {
  it("adds a run for a stretch with nothing on it", () => {
    expect(applyRunPatch([], 20, 3, 8, { color: "#10d59a" })).toEqual([
      { start: 3, end: 8, color: "#10d59a" },
    ]);
  });

  it("sets a highlight on the chosen words only, next to a colour", () => {
    const runs = applyRunPatch(
      [{ start: 0, end: 10, color: "#10d59a" }],
      20,
      4,
      6,
      { highlight: "#fde047" },
    );
    expect(runs).toEqual([
      { start: 0, end: 4, color: "#10d59a" },
      { start: 4, end: 6, color: "#10d59a", highlight: "#fde047" },
      { start: 6, end: 10, color: "#10d59a" },
    ]);
    expect(runsAt(runs, 4, 6).highlight).toBe("#fde047");
  });

  it("changes only the chosen part, and splits a run it cuts into", () => {
    const result = applyRunPatch([bold(0, 10)], 20, 4, 6, { color: "#b91c1c" });
    expect(result).toEqual([
      bold(0, 4),
      { start: 4, end: 6, bold: true, color: "#b91c1c" },
      bold(6, 10),
    ]);
  });

  it("takes a part away, drops a run left with nothing, and joins equal neighbours", () => {
    expect(applyRunPatch([bold(2, 6)], 20, 2, 6, { bold: undefined })).toEqual(
      [],
    );
    expect(
      applyRunPatch([bold(0, 4), bold(6, 10)], 20, 4, 6, { bold: true }),
    ).toEqual([bold(0, 10)]);
  });

  it("clamps the range to the text", () => {
    expect(applyRunPatch([], 5, 3, 99, { bold: true })).toEqual([bold(3, 5)]);
    expect(applyRunPatch([], 5, 4, 4, { bold: true })).toEqual([]);
  });
});

describe("runsAt", () => {
  it("says what applies to a whole stretch: the parts all of it shares", () => {
    const runs = [
      bold(0, 10),
      { start: 2, end: 4, bold: true, color: "#b91c1c" } as TextRun,
    ];
    expect(runsAt([bold(0, 4), bold(4, 8)], 1, 6)).toEqual({ bold: true });
    expect(runsAt([bold(0, 3)], 2, 6)).toEqual({});
    void runs;
  });
});

describe("reconcileTextStyles", () => {
  it("keeps runs before a change, moves runs after it, and drops runs the change touches", () => {
    const styles = { heading: [bold(0, 3), bold(4, 7), bold(8, 11)] };
    expect(
      reconcileTextStyles(
        { heading: "aaa bbb ccc dd" },
        { heading: "aaa bXb ccc dd" },
        styles,
      ),
    ).toEqual({ heading: [bold(0, 3), bold(8, 11)] });
    expect(
      reconcileTextStyles(
        { heading: "aaa bbb ccc dd" },
        { heading: "aaa Xbbb ccc dd" },
        styles,
      ),
    ).toEqual({ heading: [bold(0, 3), bold(5, 8), bold(9, 12)] });
  });

  it("stretches a run that covers the whole text", () => {
    expect(
      reconcileTextStyles(
        { heading: "Hello" },
        { heading: "Hello there" },
        {
          heading: [bold(0, 5)],
        },
      ),
    ).toEqual({ heading: [bold(0, 11)] });
  });

  it("leaves other texts alone and returns undefined when nothing is left", () => {
    expect(
      reconcileTextStyles(
        { a: "x", b: "yy" },
        { a: "x", b: "z" },
        {
          a: [bold(0, 1)],
          b: [bold(0, 1)],
        },
      ),
    ).toEqual({ a: [bold(0, 1)] });
    expect(
      reconcileTextStyles({ a: "abc" }, { a: "xyz" }, { a: [bold(1, 2)] }),
    ).toBeUndefined();
  });
});

describe("setTextStyles", () => {
  const spec = siteSpecSchema.parse(specWithSection(example("hero")));
  const id = spec.pages[0].sections[0]!.id;

  it("sets and removes the section's text styles, parsed with the schema", () => {
    const set = setTextStyles(spec, id, { heading: [bold(0, 3)] });
    expect(set.ok && set.spec.pages[0].sections[0]!.textStyles).toEqual({
      heading: [bold(0, 3)],
    });
    if (!set.ok) throw new Error("no");
    const cleared = setTextStyles(set.spec, id, undefined);
    expect(
      cleared.ok && "textStyles" in cleared.spec.pages[0].sections[0]!,
    ).toBe(false);
    expect(setTextStyles(spec, id, undefined)).toMatchObject({
      ok: false,
      reason: "unchanged",
    });
    expect(setTextStyles(spec, id, { heading: [] })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });
});
