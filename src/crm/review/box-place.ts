/** The width the floating box is given (20rem at 16px). */
export const BOX_WIDTH = 320;
/** The two buttons beside highlighted words, in a row (a little wider than the box). */
export const CHOOSE_WIDTH = 384;
/** About how tall the comment box is, for keeping it inside the frame. */
export const BOX_HEIGHT = 280;
const GAP = 8;

/**
 * Where the floating box goes, in the preview area's own coordinates: just
 * below the point, or above it when there is no room below in the frame, and
 * always inside the area's width.
 */
export function placeBox(
  anchor: { x: number; y: number },
  frame: { left: number; top: number; bottom: number },
  area: { width: number },
  width = BOX_WIDTH,
): { left: number; top: number } {
  const left = Math.max(0, Math.min(frame.left + anchor.x, area.width - width));
  const below = frame.top + anchor.y + GAP;
  const top =
    below + BOX_HEIGHT <= frame.bottom
      ? below
      : Math.max(frame.top, frame.top + anchor.y - GAP - BOX_HEIGHT);
  return { left, top };
}
