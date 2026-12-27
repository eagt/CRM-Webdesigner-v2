/**
 * What the editor's panels share (UI4.7a): the classes of the small texts, a
 * row of buttons, a notice card and a toggle button. Tokens only. Success,
 * warning and error use the `--crm-color-*` tones until UI5.1. The three-column
 * layout itself stays in `editor.module.css`.
 */

/** A hint under a heading or a field. */
export const HELP =
  "m-0 text-sm text-muted-foreground [overflow-wrap:anywhere]";

/** A status line or the title of a notice: bold, no margin. */
export const STATUS = "m-0 font-bold";

/** A problem written as words (not a live region). */
export const PROBLEM = "m-0 text-destructive [overflow-wrap:anywhere]";

/** A row of buttons that wraps. */
export const BUTTONS = "flex flex-wrap gap-2";

/** A bulleted list of changes or clashes. */
export const NOTICE_LIST = "m-0 grid gap-1 ps-4 [overflow-wrap:anywhere]";

/**
 * A notice card (a draft found, a newer version, a restore question): a Card
 * with a group role. `ring-2` is the thicker edge, so it is not told by colour.
 */
export const NOTICE = "gap-2 px-4 py-3 [overflow-wrap:anywhere]";

/**
 * An unavailable button stays focusable (`aria-disabled`, not `disabled`): a
 * dashed edge and faded text, not colour alone, and no pointer-events change
 * so a click still reaches the handler that ignores it.
 */
export const UNAVAILABLE =
  "aria-disabled:cursor-not-allowed aria-disabled:border-dashed aria-disabled:opacity-60";

/**
 * A toggle button (`aria-pressed`) with a two-line label: an inside ring and a
 * tint when pressed, so it is not told by colour alone. The inside ring leaves
 * the focus ring (a box shadow too) visible.
 */
export const TOGGLE =
  "h-auto min-h-9 flex-col items-start gap-0 rounded-xl py-1 aria-pressed:bg-muted aria-pressed:font-bold aria-pressed:inset-ring-2 aria-pressed:inset-ring-primary";
