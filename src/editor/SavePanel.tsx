import { useId, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  BUTTONS,
  NOTICE,
  NOTICE_LIST,
  PROBLEM,
  STATUS,
  UNAVAILABLE,
} from "./editor-ui";
import { statusIsProblem, statusText, type SaveStatus } from "./save-status";
import { UI } from "./strings";

export type DraftNote = "none" | "kept" | "not-kept";

export interface SavePanelProps {
  status: SaveStatus;
  draftNote: DraftNote;
  /** Can this host write versions at all, and is there something to write? */
  canSave: boolean;
  summary: string;
  onSummary: (value: string) => void;
  /** A problem with the summary, shown under it and tied to it. */
  summaryProblem: string | null;
  onSave: () => void;
  summaryRef?: Ref<HTMLTextAreaElement>;
  showForm: boolean;
}

const MAX_SUMMARY = 500;

/** Filled in the primary colour; an unavailable one is dashed and faded, not colour alone. */
const UNDO = "h-auto min-h-9 gap-2 rounded-xl py-1 font-semibold";
const UNAVAILABLE_FILLED = cn(
  UNAVAILABLE,
  "aria-disabled:bg-card aria-disabled:text-muted-foreground aria-disabled:hover:bg-card",
);

/** A curved arrow in the text colour. Drawn for the eye only: the label says it. */
function ArrowIcon({ flip }: { flip: boolean }) {
  return (
    <svg
      className="flex-none"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      focusable="false"
      style={flip ? { transform: "scaleX(-1)" } : undefined}
    >
      <path
        d="M9 14 4 9l5-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface UndoRedoProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  undoRef?: Ref<HTMLButtonElement>;
}

/**
 * Undo and Redo, drawn beside the preview size buttons, where the person
 * looks at the result. An unavailable button is `aria-disabled`, not
 * `disabled`, so it keeps focus.
 */
export function UndoRedo({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  undoRef,
}: UndoRedoProps) {
  return (
    <div
      role="group"
      aria-label={UI.save.undoRedo}
      className="ms-auto flex flex-wrap gap-2"
    >
      <Button
        ref={undoRef}
        type="button"
        className={cn(UNDO, UNAVAILABLE_FILLED)}
        aria-disabled={!canUndo}
        onClick={onUndo}
      >
        <ArrowIcon flip={false} />
        {UI.save.undo}
      </Button>
      <Button
        type="button"
        className={cn(UNDO, UNAVAILABLE_FILLED)}
        aria-disabled={!canRedo}
        onClick={onRedo}
      >
        <ArrowIcon flip />
        {UI.save.redo}
      </Button>
    </div>
  );
}

/**
 * The version summary, "Save Version" and the status line (P4.7).
 * A labelled group, not a landmark. The status line is the one live message:
 * its first part is a polite live region that changes only when the situation
 * does, and the draft note beside it is not live, so autosaving while someone
 * types never interrupts them. Nothing here moves focus. An unavailable
 * button is `aria-disabled`, not `disabled`, so it keeps focus.
 */
export function SavePanel({
  status,
  draftNote,
  canSave,
  summary,
  onSummary,
  summaryProblem,
  onSave,
  summaryRef,
  showForm,
}: SavePanelProps) {
  const ids = useId();
  const helpId = `${ids}-help`;
  const errorId = `${ids}-error`;
  const saving = status.kind === "saving";
  return (
    <Card
      size="sm"
      role="group"
      aria-label={UI.save.region}
      className="gap-2 px-3"
    >
      <p className={STATUS}>
        <span
          aria-hidden="true"
          className={statusIsProblem(status) ? "text-destructive" : undefined}
        >
          {status.kind === "clean" && status.version !== null
            ? "No unsaved changes."
            : statusText(status)}
        </span>{" "}
        <span className="font-normal">
          {draftNote === "kept"
            ? UI.save.draft.kept
            : draftNote === "not-kept"
              ? UI.save.draft.notKept
              : UI.save.draft.none}
        </span>
      </p>
      {showForm ? (
        <form
          className="grid max-w-2xl gap-2"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
        >
          <Field data-invalid={summaryProblem ? "true" : undefined}>
            <FieldLabel htmlFor={`${ids}-summary`}>
              {UI.save.summaryLabel}
            </FieldLabel>
            <Textarea
              ref={summaryRef}
              id={`${ids}-summary`}
              className="resize-y"
              rows={3}
              value={summary}
              maxLength={MAX_SUMMARY}
              aria-required="true"
              aria-invalid={summaryProblem ? true : undefined}
              aria-describedby={
                summaryProblem ? `${helpId} ${errorId}` : helpId
              }
              onChange={(event) => onSummary(event.target.value)}
            />
            <FieldDescription id={helpId}>
              {UI.save.summaryHelp}
            </FieldDescription>
            {summaryProblem ? (
              <FieldError id={errorId} role={undefined}>
                {summaryProblem}
              </FieldError>
            ) : null}
          </Field>
          <div className={BUTTONS}>
            <Button
              type="submit"
              className={UNAVAILABLE}
              aria-disabled={!canSave || saving}
            >
              {saving ? UI.save.saving : UI.save.saveVersion}
            </Button>
          </div>
        </form>
      ) : null}
    </Card>
  );
}

export interface DraftPromptProps {
  /** `false` when the draft cannot be applied (the site moved on). */
  usable: boolean;
  when: string;
  base: number;
  current: number;
  onRestore: () => void;
  onDiscard: () => void;
  /** Combine a draft from an older version with the current one (P4.10); absent when this host cannot. */
  onCombine?: () => void;
  combining?: boolean;
  /** Why the last combine did not happen, with the clashes in words. */
  combineNote?: { text: string; lines: string[] } | null;
  /** Where the prompt sits in the editor's grid (the shell's layout class). */
  className?: string;
}

/** A draft kept on this device was found: restore it or discard it. Never applied by itself. */
export function DraftPrompt({
  usable,
  when,
  base,
  current,
  onRestore,
  onDiscard,
  onCombine,
  combining = false,
  combineNote = null,
  className,
}: DraftPromptProps) {
  return (
    <Card
      size="sm"
      role="group"
      aria-label={UI.save.draftFound.heading}
      className={cn(NOTICE, className)}
    >
      <p className={STATUS}>{UI.save.draftFound.heading}</p>
      <p className="m-0">
        {usable
          ? UI.save.draftFound.usable(when)
          : UI.save.draftFound.stale(
              when,
              base,
              current,
              onCombine !== undefined,
            )}
      </p>
      {combineNote ? (
        <>
          <p className={PROBLEM}>{combineNote.text}</p>
          {combineNote.lines.length > 0 ? (
            <ul className={NOTICE_LIST}>
              {combineNote.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
      <div className={BUTTONS}>
        {!usable && onCombine ? (
          <Button
            type="button"
            className={UNAVAILABLE}
            aria-disabled={combining}
            onClick={onCombine}
          >
            {combining
              ? UI.save.draftFound.combining
              : UI.save.draftFound.combine}
          </Button>
        ) : null}
        {usable ? (
          <Button type="button" onClick={onRestore}>
            {UI.save.draftFound.restore}
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={onDiscard}>
          {UI.save.draftFound.discard}
        </Button>
      </div>
    </Card>
  );
}
