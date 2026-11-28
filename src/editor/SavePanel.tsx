import { useId, type Ref } from "react";
import { statusIsProblem, statusText, type SaveStatus } from "./save-status";
import { UI } from "./strings";
import styles from "./editor.module.css";

export type DraftNote = "none" | "kept" | "not-kept";

export interface SavePanelProps {
  status: SaveStatus;
  draftNote: DraftNote;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** Can this host write versions at all, and is there something to write? */
  canSave: boolean;
  summary: string;
  onSummary: (value: string) => void;
  /** A problem with the summary, shown under it and tied to it. */
  summaryProblem: string | null;
  onSave: () => void;
  undoRef?: Ref<HTMLButtonElement>;
  summaryRef?: Ref<HTMLInputElement>;
}

const MAX_SUMMARY = 500;

/**
 * Undo, redo, the version summary, "Save version" and the status line (P4.7).
 * A labelled group, not a landmark. The status line is the one live message:
 * its first part is a polite live region that changes only when the situation
 * does, and the draft note beside it is not live, so autosaving while someone
 * types never interrupts them. Nothing here moves focus. An unavailable
 * button is `aria-disabled`, not `disabled`, so it keeps focus.
 */
export function SavePanel({
  status,
  draftNote,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  canSave,
  summary,
  onSummary,
  summaryProblem,
  onSave,
  undoRef,
  summaryRef,
}: SavePanelProps) {
  const ids = useId();
  const helpId = `${ids}-help`;
  const errorId = `${ids}-error`;
  const saving = status.kind === "saving";
  return (
    <div role="group" aria-label={UI.save.region} className={styles.saveBar}>
      <p className={styles.saveStatus}>
        <span
          aria-live="polite"
          aria-atomic="true"
          className={
            statusIsProblem(status) ? styles.saveStatusError : undefined
          }
        >
          {statusText(status)}
        </span>{" "}
        <span>
          {draftNote === "kept"
            ? UI.save.draft.kept
            : draftNote === "not-kept"
              ? UI.save.draft.notKept
              : UI.save.draft.none}
        </span>
      </p>
      <div className={styles.saveButtons}>
        <button
          ref={undoRef}
          type="button"
          className={styles.saveButton}
          aria-disabled={!canUndo}
          onClick={onUndo}
        >
          {UI.save.undo}
        </button>
        <button
          type="button"
          className={styles.saveButton}
          aria-disabled={!canRedo}
          onClick={onRedo}
        >
          {UI.save.redo}
        </button>
      </div>
      <form
        className={styles.field}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <label htmlFor={`${ids}-summary`} className={styles.label}>
          {UI.save.summaryLabel}
        </label>
        <input
          ref={summaryRef}
          id={`${ids}-summary`}
          className={styles.input}
          type="text"
          value={summary}
          maxLength={MAX_SUMMARY}
          aria-required="true"
          aria-invalid={summaryProblem ? true : undefined}
          aria-describedby={summaryProblem ? `${helpId} ${errorId}` : helpId}
          onChange={(event) => onSummary(event.target.value)}
        />
        <p id={helpId} className={styles.help}>
          {UI.save.summaryHelp}
        </p>
        {summaryProblem ? (
          <p id={errorId} className={styles.errorText}>
            {summaryProblem}
          </p>
        ) : null}
        <div className={styles.saveButtons}>
          <button
            type="submit"
            className={styles.saveButton}
            aria-disabled={!canSave || saving}
          >
            {saving ? UI.save.saving : UI.save.saveVersion}
          </button>
        </div>
      </form>
    </div>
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
}: DraftPromptProps) {
  return (
    <div
      role="group"
      aria-label={UI.save.draftFound.heading}
      className={styles.draftPrompt}
    >
      <p className={styles.saveStatus}>{UI.save.draftFound.heading}</p>
      <p>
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
          <p className={styles.errorText}>{combineNote.text}</p>
          {combineNote.lines.length > 0 ? (
            <ul className={styles.newerList}>
              {combineNote.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
      <div className={styles.saveButtons}>
        {!usable && onCombine ? (
          <button
            type="button"
            className={styles.saveButton}
            aria-disabled={combining}
            onClick={onCombine}
          >
            {combining
              ? UI.save.draftFound.combining
              : UI.save.draftFound.combine}
          </button>
        ) : null}
        {usable ? (
          <button
            type="button"
            className={styles.saveButton}
            onClick={onRestore}
          >
            {UI.save.draftFound.restore}
          </button>
        ) : null}
        <button type="button" className={styles.saveButton} onClick={onDiscard}>
          {UI.save.draftFound.discard}
        </button>
      </div>
    </div>
  );
}
