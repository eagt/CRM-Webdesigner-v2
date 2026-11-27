import type { SiteSpec } from "@/spec";

/**
 * The session's undo history (P4.7): whole, valid specs, never patches.
 *
 * Every edit in the editor is a pure transform that returns a spec already
 * parsed with `siteSpecSchema`, so every state in here is valid by
 * construction and undo is a pointer move, not a computation that could fail.
 *
 * What is NOT in it, on purpose: the selection, the device and any other view
 * state (they never touch the spec), and undo/redo themselves (moving along
 * the history is not an entry in it).
 *
 * Pure: every function returns a new `History` and leaves its input alone.
 */
export interface History {
  /** Older states, oldest first. */
  readonly past: readonly SiteSpec[];
  readonly present: SiteSpec;
  /** States undone, the one redo restores first. */
  readonly future: readonly SiteSpec[];
  /**
   * Which kind of edit made `present`, for merging a run of the same edit
   * (typing in one section's form) into one step. `null` after undo, redo,
   * a restore or an edit with no key.
   */
  readonly lastKey: string | null;
}

/** Most steps kept; the oldest is dropped past it. Specs are small, so this is generous. */
export const HISTORY_LIMIT = 100;

export function createHistory(spec: SiteSpec): History {
  return { past: [], present: spec, future: [], lastKey: null };
}

/**
 * Records `spec` as the new present. The same spec (by identity) is not a
 * step. A new edit after an undo drops the redo states. With a `key` equal to
 * the last edit's key the present is replaced instead of pushed, so typing a
 * heading letter by letter is one undo step, not forty.
 */
export function commit(
  history: History,
  spec: SiteSpec,
  key: string | null = null,
): History {
  if (spec === history.present) return history;
  if (key !== null && key === history.lastKey) {
    return { ...history, present: spec, future: [] };
  }
  const past = [...history.past, history.present];
  return {
    past: past.length > HISTORY_LIMIT ? past.slice(-HISTORY_LIMIT) : past,
    present: spec,
    future: [],
    lastKey: key,
  };
}

export const canUndo = (history: History) => history.past.length > 0;
export const canRedo = (history: History) => history.future.length > 0;

/** One step back, or the same history when there is none. */
export function undo(history: History): History {
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    lastKey: null,
  };
}

/** One step forward, or the same history when there is none. */
export function redo(history: History): History {
  const next = history.future[0];
  if (!next) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
    lastKey: null,
  };
}

/** Ends a run of merged edits, so the next edit is a step of its own. */
export function breakRun(history: History): History {
  return history.lastKey === null ? history : { ...history, lastKey: null };
}
