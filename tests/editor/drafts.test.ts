import { describe, expect, it } from "vitest";
import {
  clearDraft,
  draftIsCurrent,
  draftKey,
  readDraft,
  sameContent,
  writeDraft,
  type DraftStorage,
} from "@/editor/drafts";
import { fixtureSpec } from "../renderer/helpers";

// P4.7: drafts kept on the device. Not versions, never trusted on the way back.

const studio = fixtureSpec("valid-studio");
const siteId = studio.meta.id;

function memory(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe("drafts", () => {
  it("writes and reads a draft back, parsed", () => {
    const storage = memory();
    expect(writeDraft(storage, { siteId, baseVersion: 3, spec: studio })).toBe(
      true,
    );
    const read = readDraft(storage, siteId);
    expect(read.kind).toBe("found");
    if (read.kind !== "found") return;
    expect(read.draft.baseVersion).toBe(3);
    expect(read.draft.spec).toEqual(studio);
    expect(storage.data.has(draftKey(siteId))).toBe(true);
  });

  it("keeps one draft per site", () => {
    const storage = memory();
    writeDraft(storage, { siteId, baseVersion: 1, spec: studio });
    expect(readDraft(storage, "00000000-0000-4000-8000-000000000999")).toEqual({
      kind: "none",
    });
  });

  it("clears a draft, and clearing nothing is fine", () => {
    const storage = memory();
    clearDraft(storage, siteId);
    writeDraft(storage, { siteId, baseVersion: 1, spec: studio });
    clearDraft(storage, siteId);
    expect(readDraft(storage, siteId)).toEqual({ kind: "none" });
  });

  it.each([
    ["not JSON", "{nope"],
    ["not an object", "[1]"],
    ["null", "null"],
    ["another format", JSON.stringify({ format: 2, siteId })],
    [
      "another site",
      JSON.stringify({
        format: 1,
        siteId: "x",
        baseVersion: 1,
        keptAt: "now",
        spec: studio,
      }),
    ],
    [
      "a bad base version",
      JSON.stringify({
        format: 1,
        siteId,
        baseVersion: 0,
        keptAt: "now",
        spec: studio,
      }),
    ],
    [
      "a spec the schema refuses",
      JSON.stringify({
        format: 1,
        siteId,
        baseVersion: 1,
        keptAt: "now",
        spec: { ...studio, pages: "no" },
      }),
    ],
    [
      "a spec of another site",
      JSON.stringify({
        format: 1,
        siteId,
        baseVersion: 1,
        keptAt: "now",
        spec: { ...studio, meta: { ...studio.meta, id: "someone-else" } },
      }),
    ],
  ])("treats %s as no draft", (_name, raw) => {
    const storage = memory();
    storage.setItem(draftKey(siteId), raw);
    expect(readDraft(storage, siteId)).toEqual({ kind: "none" });
  });

  it("never throws when the storage does", () => {
    const broken: DraftStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(writeDraft(broken, { siteId, baseVersion: 1, spec: studio })).toBe(
      false,
    );
    expect(readDraft(broken, siteId)).toEqual({ kind: "none" });
    expect(() => clearDraft(broken, siteId)).not.toThrow();
  });

  it("applies only to the version it started from", () => {
    const storage = memory();
    writeDraft(storage, { siteId, baseVersion: 2, spec: studio });
    const read = readDraft(storage, siteId);
    if (read.kind !== "found") throw new Error("expected a draft");
    expect(draftIsCurrent(read.draft, 2)).toBe(true);
    expect(draftIsCurrent(read.draft, 3)).toBe(false);
  });

  it("compares content and ignores meta (the repository stamps it on save)", () => {
    const stamped = {
      ...studio,
      meta: { ...studio.meta, version: 9, updatedBy: "someone" },
    };
    expect(sameContent(studio, stamped)).toBe(true);
    expect(
      sameContent(studio, { ...studio, pages: studio.pages.slice(1) }),
    ).toBe(false);
  });
});
