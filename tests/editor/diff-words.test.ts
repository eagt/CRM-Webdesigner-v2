import { describe, expect, it } from "vitest";
import { describeDiff } from "@/editor/diff-words";
import { addSection, moveSection } from "@/editor/transforms";
import { diffSpecs, type SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// P4.8: a version diff in plain words, from real transforms on a real fixture.

const before = fixtureSpec("valid-studio");
const words = (after: SiteSpec) =>
  describeDiff(diffSpecs(before, after), before, after);

describe("describeDiff", () => {
  it("says nothing for two specs with the same content", () => {
    const copy = structuredClone(before);
    copy.meta.version += 1;
    copy.meta.updatedAt = "2031-01-01T00:00:00.000Z";
    expect(words(copy)).toEqual([]);
  });

  it("names an added section and its page", () => {
    const page = before.pages[0];
    const result = addSection(before, page.id, "about", null);
    if (!result.ok) throw new Error("expected the section to be added");
    expect(words(result.spec)).toEqual([`Added About to “${page.title}”.`]);
  });

  it("names a moved section and its new position", () => {
    const page = before.pages.find((p) => p.sections.length >= 3)!;
    const moved = page.sections[0];
    const result = moveSection(before, page.id, moved.id, 1);
    if (!result.ok) throw new Error("expected the move");
    const [line] = words(result.spec);
    expect(line).toMatch(/^Moved .+ on “.+” to position 2\.$/);
  });

  it("names a changed field of a section, not its internals", () => {
    const after = structuredClone(before);
    const hero = after.pages
      .flatMap((p) => p.sections)
      .find((s) => s.type === "hero")!;
    (hero.content as { heading: string }).heading = "A new heading";
    expect(words(after)).toEqual([
      expect.stringMatching(/^Changed Top banner on “.+”: heading\.$/),
    ]);
  });

  it("names a design change and counts a media library change", () => {
    const after = structuredClone(before);
    after.design.tokens.colors.primary = "#112233";
    after.mediaLibrary = after.mediaLibrary.slice(1);
    const lines = words(after);
    expect(lines).toContain("Changed the design: colors.");
    expect(lines).toContain("Media library: 1 removed.");
  });

  it("is a pure function: inputs are not changed", () => {
    const after = structuredClone(before);
    after.meta.name = "Changed";
    const snapshot = JSON.stringify([before, after]);
    words(after);
    expect(JSON.stringify([before, after])).toBe(snapshot);
  });
});
