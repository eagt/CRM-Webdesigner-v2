import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { PublishFinding } from "@/spec";
import {
  BUTTONS,
  HELP,
  NOTICE,
  NOTICE_LIST,
  PROBLEM,
  STATUS,
  UNAVAILABLE,
} from "./editor-ui";
import { UI } from "./strings";

const P = UI.publish;

export interface PublishPanelProps {
  /** The version that is live, or `null` when the site is not published. */
  liveVersion: number | null;
  /** The saved version being edited, the one Publish This Version would put live. */
  editingVersion: number;
  /** Everything the gate found, blockers and warnings. */
  findings: readonly PublishFinding[];
  /** May this person publish and unpublish (the same right the server checks)? */
  canPublish: boolean;
  /** Is the draft ahead of the saved version? Publishing uses the saved one. */
  unsaved: boolean;
  /** A status save is under way. */
  busy: boolean;
  /** What the last attempt did, in words. */
  message: { kind: "ok" | "problem"; text: string } | null;
  onPublish: () => void;
  onUnpublish: () => void;
}

/**
 * Publish and unpublish (P11.1). A labelled group. It says which version is
 * live and which one is being edited; publishing puts the edited version
 * live, unpublishing takes the site down, and neither writes a version. The
 * findings are text, in two lists, so colour is never the only signal; a
 * blocker switches Publish This Version off and says so. An unavailable button is `aria-disabled`, so it keeps
 * focus and a click does nothing. The server runs the same gate and rights, so
 * this panel only tells the person early.
 */
export function PublishPanel({
  liveVersion,
  editingVersion,
  findings,
  canPublish,
  unsaved,
  busy,
  message,
  onPublish,
  onUnpublish,
}: PublishPanelProps) {
  const headingId = useId();
  const blockersId = useId();
  const warningsId = useId();
  const blockers = findings.filter((f) => f.severity === "block");
  const warnings = findings.filter((f) => f.severity === "warn");
  const live = liveVersion !== null;
  const alreadyLive = liveVersion === editingVersion;
  // Unpublishing is never held up by findings, only by rights and a request in flight. Publishing also waits for blockers, and has
  // nothing to do when this version is already the live one.
  const base = !canPublish ? P.noRight : unsaved ? P.saveFirst : null;
  const publishReason =
    base ?? (blockers.length > 0 ? P.blocked(blockers.length) : null);
  const publishOff = publishReason !== null || busy;
  // Taking the site down does not use the draft, so unsaved work is no reason to wait.
  const unpublishOff = !canPublish || busy;
  const press = (off: boolean, action: () => void) => () => {
    if (!off) action();
  };
  return (
    <Card
      size="sm"
      role="group"
      aria-labelledby={headingId}
      className={cn(NOTICE)}
    >
      <p id={headingId} className={STATUS}>
        {P.heading}
      </p>
      <p className="m-0">{P.live(liveVersion, editingVersion)}</p>

      {!alreadyLive && blockers.length > 0 ? (
        <>
          <p id={blockersId} className={STATUS}>
            {P.blockersHeading}
          </p>
          <ul aria-labelledby={blockersId} className={NOTICE_LIST}>
            {blockers.map((f) => (
              <li key={`${f.code}-${f.where}-${f.detail}`}>{P.finding(f)}</li>
            ))}
          </ul>
        </>
      ) : null}
      {!alreadyLive && warnings.length > 0 ? (
        <>
          <p id={warningsId} className={STATUS}>
            {P.warningsHeading}
          </p>
          <ul aria-labelledby={warningsId} className={NOTICE_LIST}>
            {warnings.map((f) => (
              <li key={`${f.code}-${f.where}-${f.detail}`}>{P.finding(f)}</li>
            ))}
          </ul>
        </>
      ) : null}

      {!alreadyLive && publishReason ? (
        <p className={HELP}>{publishReason}</p>
      ) : null}
      {alreadyLive && !canPublish ? <p className={HELP}>{P.noRight}</p> : null}
      <div className={BUTTONS}>
        {alreadyLive ? null : (
          <Button
            type="button"
            className={UNAVAILABLE}
            aria-disabled={publishOff}
            onClick={press(publishOff, onPublish)}
          >
            {P.publish}
          </Button>
        )}
        {live ? (
          <Button
            type="button"
            variant="outline"
            className={UNAVAILABLE}
            aria-disabled={unpublishOff}
            onClick={press(unpublishOff, onUnpublish)}
          >
            {P.unpublish}
          </Button>
        ) : null}
      </div>
      {message?.kind === "problem" ? (
        <p
          role="status"
          className={message.kind === "problem" ? PROBLEM : "m-0"}
        >
          {message.text}
        </p>
      ) : null}
    </Card>
  );
}
