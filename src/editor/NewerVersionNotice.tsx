import { useId } from "react";
import type { MergeResult } from "./merge";
import { UI } from "./strings";
import styles from "./editor.module.css";

const N = UI.newer;

export type NewerView =
  | { kind: "loading" }
  | { kind: "unreadable" }
  | {
      kind: "ready";
      /** What changed in the newer version, in words. */
      changes: string[];
      /** The merge of the person's unsaved changes, or `null` when they have none. */
      merge: MergeResult | null;
    };

export interface NewerVersionNoticeProps {
  /** The version the editor is on. */
  version: number;
  /** The newer version someone else saved. */
  newer: number;
  view: NewerView;
  /** Are there unsaved changes? */
  unsaved: boolean;
  /** Can unsaved changes be kept as a draft on this device? */
  canKeepAsDraft: boolean;
  onKeep: () => void;
  onLoad: () => void;
  onCombine: () => void;
}

/**
 * Someone else saved a newer version (P4.10): what changed, whether the
 * person's changes can be combined with it, and the choices. A labelled group,
 * not a live region: the shell announces that a newer version exists through
 * its one status, and this message is text to read. An unavailable button is
 * `aria-disabled`, so it keeps focus and says why.
 */
export function NewerVersionNotice({
  version,
  newer,
  view,
  unsaved,
  canKeepAsDraft,
  onKeep,
  onLoad,
  onCombine,
}: NewerVersionNoticeProps) {
  const headingId = useId();
  const merge = view.kind === "ready" ? view.merge : null;
  const clashes =
    merge && !merge.ok && merge.reason === "clash" ? merge.clashes : [];
  const canCombine = merge?.ok === true;
  const loadBlocked = unsaved && !canKeepAsDraft;
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className={styles.newerNotice}
    >
      <p id={headingId} className={styles.saveStatus}>
        {N.heading}
      </p>
      <p>{N.summary(newer, version)}</p>

      {view.kind === "loading" ? <p>{N.loading}</p> : null}
      {view.kind === "unreadable" ? (
        <p className={styles.errorText}>{N.unreadable}</p>
      ) : null}
      {view.kind === "ready" ? (
        <>
          <p className={styles.saveStatus}>{N.changesHeading(newer)}</p>
          {view.changes.length === 0 ? (
            <p>{N.changesNone}</p>
          ) : (
            <ul className={styles.newerList}>
              {view.changes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      {!unsaved && view.kind === "ready" ? <p>{N.noUnsaved}</p> : null}
      {canCombine ? <p>{N.canCombine(newer)}</p> : null}
      {clashes.length > 0 ? (
        <>
          <p className={styles.errorText}>{N.blocked(clashes.length, newer)}</p>
          <ul className={styles.newerList}>
            {clashes.map((clash) => (
              <li key={clash.text}>{clash.text}</li>
            ))}
          </ul>
          <p>{N.blockedHelp}</p>
        </>
      ) : null}
      {merge && !merge.ok && merge.reason === "invalid" ? (
        <p className={styles.errorText}>{N.invalid}</p>
      ) : null}
      {loadBlocked ? (
        <p className={styles.errorText}>{N.needsStorage}</p>
      ) : null}

      <div className={styles.saveButtons}>
        <button type="button" className={styles.saveButton} onClick={onKeep}>
          {N.keep}
        </button>
        <button
          type="button"
          className={styles.saveButton}
          aria-disabled={loadBlocked || view.kind !== "ready"}
          onClick={onLoad}
        >
          {unsaved ? N.loadKeep(newer) : N.load(newer)}
        </button>
        {unsaved && view.kind === "ready" ? (
          <button
            type="button"
            className={styles.saveButton}
            aria-disabled={!canCombine}
            onClick={onCombine}
          >
            {N.combine(newer)}
          </button>
        ) : null}
      </div>
    </div>
  );
}
