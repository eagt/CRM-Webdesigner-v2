/** The width the floating box is given (20rem at 16px). */
export const BOX_WIDTH = 320;
/** The two buttons beside highlighted words, in a row (a little wider than the box). */
export const CHOOSE_WIDTH = 384;
const GAP = 8;

/**
 * Where the floating box goes, in the preview area's own coordinates: just
 * below the point and always inside the area's width. It may extend below
 * the frame, so text at the bottom keeps its controls nearby.
 */
export function placeBox(
  anchor: { x: number; y: number },
  frame: { left: number; top: number; bottom: number },
  area: { width: number },
  width = BOX_WIDTH,
): { left: number; top: number } {
  const left = Math.max(0, Math.min(frame.left + anchor.x, area.width - width));
  const top = frame.top + anchor.y + GAP;
  return { left, top };
}
