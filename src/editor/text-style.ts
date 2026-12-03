import { stringLeaves } from "./inline-edit";
import {
  adjustShade,
  contrastRatio,
  CONTRAST_REQUIREMENTS,
  type DesignTokens,
  type SectionStyle,
  type TextRun,
  type TextStyles,
} from "@/spec";

/**
 * The runs of a text (P3.17) as pure functions: change the look of a stretch,
 * read what a stretch shares, and keep the runs right when the text changes.
 */

type Look = Omit<TextRun, "start" | "end">;
/** A part set to `undefined` is taken away. */
export type TextRunPatch = {
  [K in keyof Look]?: Look[K] | undefined;
};

const KEYS = ["color", "font", "size", "bold", "highlight"] as const;
const same = (a: Look, b: Look) =>
  KEYS.every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]));
const lookOf = (run: TextRun): Look => {
  const { start, end, ...look } = run;
  void start;
  void end;
  return look;
};
const empty = (look: Look) => KEYS.every((key) => look[key] === undefined);

/** The runs after giving the stretch `start`..`end` of a text of `length` characters the look in `patch`. */
export function applyRunPatch(
  runs: readonly TextRun[],
  length: number,
  start: number,
  end: number,
  patch: TextRunPatch,
): TextRun[] {
  const from = Math.max(0, Math.min(start, length));
  const to = Math.max(0, Math.min(end, length));
  if (to <= from) return [...runs];
  const cuts = new Set<number>([from, to]);
  for (const run of runs) {
    cuts.add(run.start);
    cuts.add(run.end);
  }
  const points = [...cuts].filter((p) => p <= length).sort((a, b) => a - b);
  const pieces: TextRun[] = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const base = runs.find((run) => run.start <= a && run.end >= b);
    let look: Look = base ? lookOf(base) : {};
    if (a >= from && b <= to) {
      const merged: Record<string, unknown> = { ...look };
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete merged[key];
        else merged[key] = value;
      }
      look = merged as Look;
    }
    if (empty(look)) continue;
    const last = pieces[pieces.length - 1];
    if (last && last.end === a && same(lookOf(last), look)) last.end = b;
    else pieces.push({ ...look, start: a, end: b } as TextRun);
  }
  return pieces;
}

/** What the whole stretch has in common (a part only when every character has it). */
export function runsAt(
  runs: readonly TextRun[],
  start: number,
  end: number,
): Look {
  if (end <= start) return {};
  const covering = runs.filter((run) => run.end > start && run.start < end);
  let covered = start;
  for (const run of covering) {
    if (run.start > covered) return {};
    covered = Math.max(covered, run.end);
  }
  if (covered < end) return {};
  const first = lookOf(covering[0]!);
  const result: Record<string, unknown> = {};
  for (const key of KEYS) {
    if (
      first[key] !== undefined &&
      covering.every(
        (run) => JSON.stringify(run[key]) === JSON.stringify(first[key]),
      )
    ) {
      result[key] = first[key];
    }
  }
  return result as Look;
}

function adjust(
  runs: readonly TextRun[],
  before: string,
  after: string,
): TextRun[] {
  if (before === after) return [...runs];
  // A run over the whole text keeps covering the whole text.
  const whole =
    runs.length === 1 && runs[0]!.start === 0 && runs[0]!.end === before.length;
  if (whole)
    return after.length > 0 ? [{ ...runs[0]!, end: after.length }] : [];
  let prefix = 0;
  while (
    prefix < before.length &&
    prefix < after.length &&
    before[prefix] === after[prefix]
  ) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const delta = after.length - before.length;
  const result: TextRun[] = [];
  for (const run of runs) {
    if (run.end <= prefix) result.push(run);
    else if (run.start >= before.length - suffix) {
      result.push({ ...run, start: run.start + delta, end: run.end + delta });
    }
  }
  return result;
}

/**
 * The text styles after the content changed from `before` to `after`: runs
 * before the change stay, runs after it move with the text, runs it touches
 * go. `undefined` when no run is left.
 */
export function reconcileTextStyles(
  before: unknown,
  after: unknown,
  styles: TextStyles,
): TextStyles | undefined {
  const old = new Map(
    stringLeaves(before).map((l) => [l.path.join("."), l.value]),
  );
  const now = new Map(
    stringLeaves(after).map((l) => [l.path.join("."), l.value]),
  );
  const next: TextStyles = {};
  for (const [path, runs] of Object.entries(styles)) {
    const a = old.get(path);
    const b = now.get(path);
    if (a === undefined || b === undefined) continue;
    const kept = adjust(runs, a, b);
    if (kept.length > 0) next[path] = kept;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** A styled stretch whose colour is hard to read on what is behind it (P3.20b). */
export interface RunContrast {
  /** The words' colour: their own, else the section's text, else the site's. */
  foreground: string;
  /** Behind them: their highlight, else the section's background, else the site's. */
  background: string;
  ratio: number;
  required: number;
  /** The nearest shade of `foreground` that reads on `background`. */
  suggestion: string;
}

/**
 * The contrast of styled words, or `null` when they read well or have no
 * colour or highlight of their own (then the section's own check applies).
 * Always 4.5:1: the panel cannot tell how large the words are drawn, so it
 * asks for what body text needs. In the dark theme the words' colour is moved
 * when the page is drawn (P3.20a), so the light theme is what is checked.
 */
export function runContrast(
  look: Partial<Look>,
  sectionStyle: SectionStyle | undefined,
  siteColors: DesignTokens["colors"],
): RunContrast | null {
  if (!look.color && !look.highlight) return null;
  const foreground = (
    look.color ??
    sectionStyle?.textColor ??
    siteColors.text
  ).toLowerCase();
  const background = (
    look.highlight ??
    sectionStyle?.backgroundColor ??
    siteColors.background
  ).toLowerCase();
  const required = CONTRAST_REQUIREMENTS.text;
  const ratio = contrastRatio(foreground, background);
  if (ratio >= required) return null;
  return {
    foreground,
    background,
    ratio,
    required,
    suggestion: adjustShade(foreground, background, required).hex,
  };
}
