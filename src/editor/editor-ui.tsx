/**
 * What the editor's panels share (UI4.7a): the classes of the small texts, a
 * row of buttons, a notice card and a toggle button. Tokens only. Success,
 * warning and error use the `--crm-color-*` status tokens (UI5.1 kept them). The three-column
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

/**
 * A group of fields (UI4.7b): a field set with an edge. One column that can
 * shrink (`minmax(0,1fr)`), so a long option or name never pushes a control out
 * of the panel.
 */
export const GROUP =
  "m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 rounded-xl border border-border px-3 pt-2 pb-3";

/** The title of a group: bold, small, no margin under it. */
export const LEGEND = "mb-0 px-1 text-sm font-bold";

/** One field: its label, control and message, tight, in a column that can shrink. */
export const FIELD = "min-w-0 gap-1";

/** The label of a field: bold, as the old forms had it. */
export const LABEL = "font-bold";

/** The word "required" after a label: plain and small. */
export const REQUIRED_MARK = "text-xs font-normal text-muted-foreground";

/** A button that adds, removes or moves an entry: it may wrap, at least 36px high. */
export const ACTION = "h-auto min-h-9 min-w-9 whitespace-normal py-1";

/** A read-only line (a media name, a form id): a dashed edge. */
export const READ_ONLY =
  "m-0 rounded-lg border border-dashed border-border px-2 py-1 [overflow-wrap:anywhere]";

/** A list of rows with no bullets, one column that can shrink (UI4.7c). */
export const LIST = "m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0";

/**
 * One entry of a list of links or items (a navbar link, a gallery item): its
 * fields and buttons, a line under it but not under the last one.
 */
export const ENTRY =
  "grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 border-b border-border pb-3 last:border-b-0 last:pb-0";

/**
 * A row button that opens an entry (a blog post): a bold title and a second
 * line marked `data-meta`; the open one is tinted with an inside ring.
 */
export const ROW_BUTTON =
  "h-auto min-h-9 w-full flex-col items-start justify-start gap-1 whitespace-normal rounded-xl px-3 py-2 text-start aria-[current=true]:bg-muted aria-[current=true]:inset-ring-2 aria-[current=true]:inset-ring-primary";

/** The second line of a row button: on the button's grey, 70% text is AA. */
export const ROW_META =
  "text-sm font-normal text-foreground/70 [overflow-wrap:anywhere]";

/** A colour swatch and its hex field side by side. */
export const COLOUR_ROW =
  "grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-2";

/** The native colour picker, as big as a control, with the focus ring of one. */
export const SWATCH =
  "size-9 cursor-pointer rounded-lg border border-border bg-background p-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** A contrast warning: a thick edge at the start, so it is not told by colour alone. */
export const WARNING =
  "m-0 border-s-4 border-[var(--crm-color-warning)] ps-2 text-sm font-bold text-[var(--crm-color-warning)] [overflow-wrap:anywhere]";
