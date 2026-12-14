import { TEXT_BOX_MIN_WIDTH, TEXT_BOX_SPACES, type TextBox } from "@/spec";

/**
 * The box of a text (X.17) as pure functions: snap values to what the spec
 * allows, change one part of a box, and turn a drag on one edge into a change.
 */

/** A width as a whole share, in steps of 5, from the least to the whole. */
export function snapWidth(percent: number): number {
  const stepped = Math.round(percent / 5) * 5;
  return Math.max(TEXT_BOX_MIN_WIDTH, Math.min(100, stepped));
}

/**
 * The nearest step a box can have, negative ones included (down to -48, never
 * further), or `undefined` (no space) for a pull too small to count.
 */
export function snapSpace(px: number): number | undefined {
  const smallest = Math.min(...TEXT_BOX_SPACES.map(Math.abs));
  if (Math.abs(px) < smallest / 2) return undefined;
  let best = TEXT_BOX_SPACES[0]!;
  for (const step of TEXT_BOX_SPACES) {
    if (Math.abs(step - px) < Math.abs(best - px)) best = step;
  }
  return best;
}

/** A part set to `undefined` is taken away. */
export type TextBoxPatch = { [K in keyof TextBox]?: TextBox[K] | undefined };

/** The box after the patch; `undefined` when nothing is left. Full width is no width. */
export function applyBoxPatch(
  box: TextBox | undefined,
  patch: TextBoxPatch,
): TextBox | undefined {
  const merged: Record<string, unknown> = { ...box };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || (key === "width" && value === 100)) {
      delete merged[key];
    } else merged[key] = value;
  }
  return Object.keys(merged).length > 0 ? (merged as TextBox) : undefined;
}

export type BoxEdge = "left" | "right" | "top" | "bottom";

export interface DragInput {
  edge: BoxEdge;
  /** How far the pointer moved since the drag began, in pixels. */
  dx: number;
  dy: number;
  /** The box's width when the drag began, and the width it is a share of. */
  startWidthPx: number;
  containerPx: number;
  /** The spaces the box had when the drag began. */
  startAbove: number | undefined;
  startBelow: number | undefined;
}

/**
 * What a drag on one edge changes: the sides change the width, the top edge the
 * space above (pulling up adds space, pushing it down past none pulls the text up), the
 * bottom edge the space below (pulling down adds space, up pulls the next text closer). Never a height, so text is never cut off.
 */
export function dragPatch(input: DragInput): TextBoxPatch {
  const { edge, dx, dy, startWidthPx, containerPx } = input;
  if (edge === "right" || edge === "left") {
    const px = startWidthPx + (edge === "right" ? dx : -dx);
    return { width: snapWidth((px / Math.max(containerPx, 1)) * 100) };
  }
  if (edge === "bottom") {
    return { below: snapSpace((input.startBelow ?? 0) + dy) };
  }
  return { above: snapSpace((input.startAbove ?? 0) - dy) };
}
