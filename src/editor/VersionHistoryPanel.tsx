"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { diffSpecs } from "@/spec";
import { describeDiff } from "./diff-words";
import type { HistoryHost, ListOutcome } from "./save-types";
import type { HistoryEntry } from "@/crm/version-history";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BUTTONS, HELP, NOTICE, STATUS, UNAVAILABLE } from "./editor-ui";
import { UI } from "./strings";
import { FoldPanel } from "./FoldPanel";

const H = UI.history;

export interface VersionHistoryPanelProps {
  /** `null` when this host has no repository (the fixture): the panel says so. */
  host: HistoryHost | null;
  /** The version the editor is on; the list is read again when it changes. */
  currentVersion: number | null;
  /** Are there changes not yet saved? The restore says what happens to them. */
  hasUnsaved: boolean;
  /** Restores `version` on top of the current one; the shell adopts the result. */
  onRestore: (version: number) => Promise<RestoreResult>;
  announce: (message: string) => void;
  /** May this person restore (P5.7)? When not, there is no Restore button and the panel says so. */
  canRestore?: boolean;
  showCleanStatus?: boolean;
}

export type RestoreResult =
  { ok: true; version: number; kept: boolean } | { ok: false; message: string };

interface Shown {
  version: number;
  previous: number | null;
  lines: string[];
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en", {
    dateStyle: "medium",
    timeStyle: "short",
  });

/**
 * The version history (P4.8): the saved versions newest first, "Show changes"
 * for one, and "Restore" with a confirmation. Opened on request, so the editor
 * reads nothing until the team asks. Nothing here moves focus except where a
 * control disappears (the confirmation, the restore): then focus goes to a
 * heading in this panel, never to the page's start. Words go through the
 * shell's live region (`announce`); loading and failures are text, not
 * `role="status"`, so the page keeps its one status.
 */
export function VersionHistoryPanel({
  host,
  currentVersion,
  hasUnsaved,
  onRestore,
  canRestore = true,
  showCleanStatus = false,
  announce,
}: VersionHistoryPanelProps) {
  const ids = useId();
  const listId = `${ids}-list`;
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [focusHeading, setFocusHeading] = useState(0);
  useEffect(() => {
    if (focusHeading > 0) headingRef.current?.focus();
  }, [focusHeading]);
  const confirmRef = useRef<HTMLHeadingElement>(null);
  const diffRef = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLElement>(null);

  // Which version the first page was read for (`null`: not read yet). While
  // it differs from the current version, the list is loading.
  const [loadedFor, setLoadedFor] = useState<{ version: number | null } | null>(
    null,
  );
  const [paging, setPaging] = useState(false);
  // Only the read that follows opening the panel is announced: the read after
  // a restore or a save must not replace that message in the live region.
  const announceNextLoad = useRef(false);
  const loading =
    open && (loadedFor === null || loadedFor.version !== currentVersion);

  /** Takes in an answer from the host: the first page (`before` unset) or a later one. */
  const apply = useCallback(
    (outcome: ListOutcome | null, before: number | undefined) => {
      setPaging(false);
      if (before === undefined) setLoadedFor({ version: currentVersion });
      if (!outcome || !outcome.ok) {
        setProblem(
          outcome && outcome.reason === "signed-out"
            ? H.signedOut
            : outcome && outcome.reason === "not-allowed"
              ? H.notAllowed
              : H.failed,
        );
        return;
      }
      setProblem(null);
      setEntries((old) =>
        before === undefined ? outcome.entries : [...old, ...outcome.entries],
      );
      setHasMore(outcome.hasMore);
      if (before !== undefined) {
        announce(H.moreLoaded(outcome.entries.length));
      } else if (announceNextLoad.current) {
        announceNextLoad.current = false;
        announce(H.loaded(outcome.entries.length));
      }
    },
    [announce, currentVersion],
  );

  // A new current version (a save, a restore) means a new first page. An
  // answer that arrives after the panel closed or the version moved is dropped.
  useEffect(() => {
    if (!open || !host) return;
    let stale = false;
    host
      .list({})
      .catch(() => null)
      .then((outcome) => {
        if (!stale) apply(outcome, undefined);
      });
    return () => {
      stale = true;
    };
  }, [open, host, apply]);

  if (!host) {
    return (
      <FoldPanel headingId={`${ids}-h`} heading={H.heading}>
        <p className={HELP}>{H.unavailable}</p>
      </FoldPanel>
    );
  }

  const showChanges = async (version: number) => {
    const outcome = await host.compare({ version }).catch(() => null);
    if (!outcome || !outcome.ok) {
      setProblem(
        outcome && outcome.reason === "not-allowed" ? H.notAllowed : H.failed,
      );
      return;
    }
    const lines = outcome.previous
      ? (() => {
          const diff = diffSpecs(outcome.previous.spec, outcome.spec);
          return describeDiff(diff, outcome.previous.spec, outcome.spec);
        })()
      : [];
    setShown({
      version,
      previous: outcome.previous?.version ?? null,
      lines,
    });
    setProblem(null);
    announce(
      outcome.previous
        ? H.diffShown(version, lines.length)
        : H.diffFirst(version),
    );
  };

  const confirmRestore = async (version: number) => {
    setRestoring(true);
    const result = await onRestore(version);
    setRestoring(false);
    setConfirming(null);
    if (result.ok) {
      setShown(null);
      announce(H.restored(version, result.version, result.kept));
      // The list is read again by the effect (the current version changed).
    } else {
      setProblem(result.message);
      announce(result.message);
    }
    // After the confirmation is gone (an effect, so it runs once the screen has
    // changed, not before it).
    setFocusHeading((n) => n + 1);
  };

  const cancelRestore = (version: number) => {
    setConfirming(null);
    root.current
      ?.querySelector<HTMLButtonElement>(`[data-restore="${version}"]`)
      ?.focus();
  };

  const next = (currentVersion ?? 0) + 1;
  const oldest =
    entries.length > 0 ? entries[entries.length - 1].version : null;

  return (
    <FoldPanel
      rootRef={root}
      compactHeading
      headingId={`${ids}-h`}
      heading={
        <>
          {" "}
          {H.heading}
          {currentVersion !== null ? (
            <Badge
              variant="outline"
              className="ms-3 border-[var(--crm-color-success)] bg-[var(--crm-color-success-bg)] text-[var(--crm-color-success)]"
            >
              Version {currentVersion}
            </Badge>
          ) : null}
        </>
      }
      headingRef={headingRef}
      headingTabIndex={-1}
    >
      <p className={HELP}>{H.help}</p>
      <div className={BUTTONS}>
        <Button
          type="button"
          variant="outline"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => {
            announceNextLoad.current = !open;
            setOpen(!open);
            if (open) {
              setLoadedFor(null);
              setShown(null);
              setConfirming(null);
            }
          }}
        >
          {open ? H.hide : H.show}
        </Button>
        {showCleanStatus ? (
          <span className="ms-3 self-center font-semibold text-muted-foreground">
            No unsaved changes.
          </span>
        ) : null}
      </div>
      <div id={listId}>
        {open ? (
          <>
            {loading && entries.length === 0 ? (
              <p className={HELP}>{H.loading}</p>
            ) : null}
            {problem ? <Alert variant="destructive">{problem}</Alert> : null}
            {canRestore ? null : <p className={HELP}>{UI.rights.noRestore}</p>}
            <ol
              aria-label={H.listLabel}
              className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0"
            >
              {entries.map((entry) => (
                <li key={entry.version} className="min-w-0">
                  <Card
                    size="sm"
                    className="gap-1 px-3 [overflow-wrap:anywhere]"
                  >
                    <p className={STATUS}>
                      {H.entry(entry.version, when(entry.createdAt))}
                      {entry.version === currentVersion
                        ? ` (${H.current})`
                        : ""}
                    </p>
                    <p className="m-0">{entry.summary}</p>
                    <div className={BUTTONS}>
                      <Button
                        type="button"
                        variant="outline"
                        className="aria-pressed:bg-muted aria-pressed:inset-ring-2 aria-pressed:inset-ring-primary"
                        aria-pressed={shown?.version === entry.version}
                        onClick={() => void showChanges(entry.version)}
                      >
                        {H.showChanges(entry.version)}
                      </Button>
                      {canRestore && entry.version !== currentVersion ? (
                        <Button
                          type="button"
                          variant="outline"
                          data-restore={entry.version}
                          onClick={() => {
                            setConfirming(entry.version);
                            // Moves focus to the question, so it is read before the choice.
                            requestAnimationFrame(() =>
                              confirmRef.current?.focus(),
                            );
                          }}
                        >
                          {H.restore(entry.version)}
                        </Button>
                      ) : null}
                    </div>
                    {confirming === entry.version ? (
                      <Card
                        size="sm"
                        role="group"
                        aria-labelledby={`${ids}-c`}
                        className={NOTICE}
                      >
                        <h3
                          id={`${ids}-c`}
                          ref={confirmRef}
                          tabIndex={-1}
                          className={`${STATUS} focus:outline-none`}
                        >
                          {H.confirmHeading(entry.version)}
                        </h3>
                        <p className="m-0">
                          {H.confirmText(entry.version, next)}
                        </p>
                        {hasUnsaved ? (
                          <p className="m-0">{H.confirmUnsaved}</p>
                        ) : null}
                        <div className={BUTTONS}>
                          <Button
                            type="button"
                            className={UNAVAILABLE}
                            aria-disabled={restoring}
                            onClick={() => {
                              if (!restoring)
                                void confirmRestore(entry.version);
                            }}
                          >
                            {restoring
                              ? H.restoring
                              : H.confirmYes(entry.version)}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => cancelRestore(entry.version)}
                          >
                            {H.confirmCancel}
                          </Button>
                        </div>
                      </Card>
                    ) : null}
                  </Card>
                </li>
              ))}
            </ol>
            {hasMore && oldest !== null ? (
              <div className={BUTTONS}>
                <Button
                  type="button"
                  variant="outline"
                  className={UNAVAILABLE}
                  aria-disabled={paging}
                  onClick={() => {
                    if (paging) return;
                    setPaging(true);
                    void host
                      .list({ before: oldest })
                      .catch(() => null)
                      .then((outcome) => apply(outcome, oldest));
                  }}
                >
                  {H.more}
                </Button>
              </div>
            ) : null}
            {shown ? (
              <Card
                size="sm"
                role="region"
                aria-labelledby={`${ids}-d`}
                className="gap-2 px-3 [overflow-wrap:anywhere]"
              >
                <h3
                  id={`${ids}-d`}
                  ref={diffRef}
                  tabIndex={-1}
                  className={`${STATUS} focus:outline-none`}
                >
                  {H.diffHeading(shown.version)}
                </h3>
                <p className={HELP}>
                  {shown.previous === null
                    ? H.diffFirst(shown.version)
                    : H.diffAgainst(shown.version, shown.previous)}
                </p>
                {shown.previous !== null && shown.lines.length === 0 ? (
                  <p className="m-0">{H.diffNone}</p>
                ) : (
                  <ul className="m-0 grid gap-1 ps-4">
                    {shown.lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
                <div className={BUTTONS}>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShown(null)}
                  >
                    {H.diffClose}
                  </Button>
                </div>
              </Card>
            ) : null}
          </>
        ) : null}
      </div>
    </FoldPanel>
  );
}
