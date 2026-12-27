import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  BUTTONS,
  NOTICE_LIST,
  PROBLEM,
  STATUS,
  UNAVAILABLE,
} from "./editor-ui";
import type { MergeResult } from "./merge";
import { UI } from "./strings";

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
  /** Where the notice sits in the editor's grid (the shell's layout class). */
  className?: string;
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
  className,
}: NewerVersionNoticeProps) {
  const headingId = useId();
  const merge = view.kind === "ready" ? view.merge : null;
  const clashes =
    merge && !merge.ok && merge.reason === "clash" ? merge.clashes : [];
  const canCombine = merge?.ok === true;
  const loadBlocked = unsaved && !canKeepAsDraft;
  return (
    <Card
      size="sm"
      role="group"
      aria-labelledby={headingId}
      className={cn(
        "gap-2 px-4 py-3 ring-2 ring-destructive [overflow-wrap:anywhere]",
        className,
      )}
    >
      <p id={headingId} className={STATUS}>
        {N.heading}
      </p>
      <p className="m-0">{N.summary(newer, version)}</p>

      {view.kind === "loading" ? <p className="m-0">{N.loading}</p> : null}
      {view.kind === "unreadable" ? (
        <p className={PROBLEM}>{N.unreadable}</p>
      ) : null}
      {view.kind === "ready" ? (
        <>
          <p className={STATUS}>{N.changesHeading(newer)}</p>
          {view.changes.length === 0 ? (
            <p className="m-0">{N.changesNone}</p>
          ) : (
            <ul className={NOTICE_LIST}>
              {view.changes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      {!unsaved && view.kind === "ready" ? (
        <p className="m-0">{N.noUnsaved}</p>
      ) : null}
      {canCombine ? <p className="m-0">{N.canCombine(newer)}</p> : null}
      {clashes.length > 0 ? (
        <>
          <p className={PROBLEM}>{N.blocked(clashes.length, newer)}</p>
          <ul className={NOTICE_LIST}>
            {clashes.map((clash) => (
              <li key={clash.text}>{clash.text}</li>
            ))}
          </ul>
          <p className="m-0">{N.blockedHelp}</p>
        </>
      ) : null}
      {merge && !merge.ok && merge.reason === "invalid" ? (
        <p className={PROBLEM}>{N.invalid}</p>
      ) : null}
      {loadBlocked ? <p className={PROBLEM}>{N.needsStorage}</p> : null}

      <div className={BUTTONS}>
        <Button type="button" variant="outline" onClick={onKeep}>
          {N.keep}
        </Button>
        <Button
          type="button"
          className={UNAVAILABLE}
          aria-disabled={loadBlocked || view.kind !== "ready"}
          onClick={onLoad}
        >
          {unsaved ? N.loadKeep(newer) : N.load(newer)}
        </Button>
        {unsaved && view.kind === "ready" ? (
          <Button
            type="button"
            className={UNAVAILABLE}
            aria-disabled={!canCombine}
            onClick={onCombine}
          >
            {N.combine(newer)}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
