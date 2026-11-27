import { describe, expect, it } from "vitest";
import {
  HISTORY_LIMIT,
  breakRun,
  canRedo,
  canUndo,
  commit,
  createHistory,
  redo,
  undo,
} from "@/editor/history";
import { moveSection } from "@/editor/transforms";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// P4.7: the session's undo history. Whole, valid specs; nothing else in it.

const base = fixtureSpec("valid-studio");
/** A different, valid spec each time: the site name changes. */
const named = (name: string): SiteSpec => ({
  ...base,
  meta: { ...base.meta, name },
});

describe("the history", () => {
  it("starts with the spec and nothing to undo or redo", () => {
    const h = createHistory(base);
    expect(h.present).toBe(base);
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
  });

  it("pushes an edit, undoes it and redoes it", () => {
    const a = named("A");
    const b = named("B");
    let h = commit(commit(createHistory(base), a), b);
    expect(h.present).toBe(b);
    h = undo(h);
    expect(h.present).toBe(a);
    h = undo(h);
    expect(h.present).toBe(base);
    expect(canUndo(h)).toBe(false);
    h = redo(redo(h));
    expect(h.present).toBe(b);
    expect(canRedo(h)).toBe(false);
  });

  it("undo and redo with nothing to do return the same history", () => {
    const h = createHistory(base);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it("a new edit after an undo drops the redo states", () => {
    const h = undo(commit(commit(createHistory(base), named("A")), named("B")));
    expect(canRedo(h)).toBe(true);
    const c = named("C");
    const next = commit(h, c);
    expect(canRedo(next)).toBe(false);
    expect(next.present).toBe(c);
    expect(next.past.map((s) => s.meta.name)).toEqual([base.meta.name, "A"]);
  });

  it("the same spec is not a step", () => {
    const h = createHistory(base);
    expect(commit(h, base)).toBe(h);
  });

  it("merges edits with the same key into one step, and only while the key repeats", () => {
    let h = createHistory(base);
    h = commit(h, named("T"), "content:hero-1");
    h = commit(h, named("Ty"), "content:hero-1");
    h = commit(h, named("Typ"), "content:hero-1");
    expect(h.past).toHaveLength(1);
    expect(undo(h).present).toBe(base);

    // Another key, or no key, starts a new step.
    h = commit(h, named("Other"), "content:cta-1");
    expect(h.past).toHaveLength(2);
    h = commit(h, named("Plain"));
    h = commit(h, named("Plain2"), "content:cta-1");
    expect(h.past).toHaveLength(4);
  });

  it("breakRun ends a run, and undo and redo end it too", () => {
    let h = commit(createHistory(base), named("A"), "k");
    h = breakRun(h);
    h = commit(h, named("B"), "k");
    expect(h.past).toHaveLength(2);
    h = redo(undo(h));
    h = commit(h, named("C"), "k");
    expect(h.past).toHaveLength(3);
    expect(breakRun(createHistory(base))).toEqual(createHistory(base));
  });

  it("a merged edit still drops the redo states", () => {
    let h = commit(createHistory(base), named("A"), "k");
    h = commit(h, named("B"));
    h = undo(h);
    h = commit(h, named("C"), "k");
    expect(canRedo(h)).toBe(false);
  });

  it("keeps at most HISTORY_LIMIT steps and drops the oldest", () => {
    let h = createHistory(base);
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) h = commit(h, named(`N${i}`));
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0].meta.name).toBe("N4");
    let back = h;
    for (let i = 0; i < HISTORY_LIMIT; i++) back = undo(back);
    expect(canUndo(back)).toBe(false);
  });

  it("never changes its input", () => {
    const h = commit(createHistory(base), named("A"));
    const before = JSON.stringify(h);
    undo(h);
    redo(h);
    commit(h, named("B"));
    breakRun(h);
    expect(JSON.stringify(h)).toBe(before);
  });

  it("holds only whole, valid specs when fed by the real transforms", () => {
    const page = base.pages[0];
    let h = createHistory(base);
    const first = moveSection(h.present, page.id, page.sections[0].id, 1);
    if (first.ok) h = commit(h, first.spec);
    for (const state of [h.present, ...h.past, ...h.future]) {
      expect(siteSpecSchema.safeParse(state).success).toBe(true);
    }
    expect(h.past).toHaveLength(1);
  });

  it("has no field for the selection or the device", () => {
    expect(Object.keys(createHistory(base)).sort()).toEqual([
      "future",
      "lastKey",
      "past",
      "present",
    ]);
  });
});
