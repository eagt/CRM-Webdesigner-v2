"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import type { DecideOutcome } from "./decide";
import { TEXT_EDITS } from "./strings";
import type { TextEdit } from "./text-edits";

/** A change for the queue: where the text is, and what the site says now. */
export interface QueueEdit extends TextEdit {
  where: string;
  /** The words on the site now, or `null` when the text can no longer be changed here. */
  live: string | null;
  /** The site's words are not the ones the client read. */
  stale: boolean;
}

export interface TextEditsQueueActions {
  decide: (request: unknown) => Promise<DecideOutcome>;
}

const WRAP = "whitespace-pre-wrap [overflow-wrap:anywhere]";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : `${dateFormat.format(date)} UTC`;
}

/**
 * The team's queue of pending client changes (P11.6): each change with the
 * words as the client sent them, the words on the site now (both, when the
 * site has moved on), and Approve or Reject. Approving writes a new version
 * on the server; rejecting needs a note the client reads. The server checks
 * who may decide and what is still possible; this screen only asks.
 */
export function TextEditsQueue({
  companyId,
  edits,
  canDecide,
  actions,
}: {
  companyId: string;
  edits: readonly QueueEdit[];
  canDecide: boolean;
  actions: TextEditsQueueActions;
}) {
  if (edits.length === 0) {
    return (
      <p className="m-0 text-muted-foreground">{TEXT_EDITS.queue.empty}</p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {edits.map((edit) => (
        <QueueItem
          key={edit.id}
          companyId={companyId}
          edit={edit}
          canDecide={canDecide}
          actions={actions}
        />
      ))}
    </div>
  );
}

function QueueItem({
  companyId,
  edit,
  canDecide,
  actions,
}: {
  companyId: string;
  edit: QueueEdit;
  canDecide: boolean;
  actions: TextEditsQueueActions;
}) {
  const router = useRouter();
  const id = useId();
  const [busy, start] = useTransition();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function decide(request: Record<string, string>) {
    setError(null);
    start(async () => {
      const out = await actions.decide({
        companyId,
        editId: edit.id,
        ...request,
      });
      if (out.ok) router.refresh();
      else setError(TEXT_EDITS.queue.failure[out.code]);
    });
  }

  const words: { label: string; text: string }[] = [];
  if (edit.stale || edit.live === null) {
    words.push({ label: TEXT_EDITS.queue.wasLabel, text: edit.before });
  }
  if (edit.live !== null) {
    words.push({ label: TEXT_EDITS.queue.liveLabel, text: edit.live });
  }
  words.push({ label: TEXT_EDITS.queue.newLabel, text: edit.after });

  return (
    <article
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3 rounded-lg border border-border p-4"
    >
      <div className="flex flex-col gap-1">
        <h3 id={`${id}-title`} className="m-0 text-base font-medium">
          {edit.where}
        </h3>
        <p className="m-0 text-sm text-muted-foreground">
          {TEXT_EDITS.queue.sentBy(when(edit.createdAt))}
        </p>
      </div>
      {edit.live === null ? (
        <Alert role="note">{TEXT_EDITS.queue.goneNotice}</Alert>
      ) : edit.stale ? (
        <Alert role="note">{TEXT_EDITS.queue.staleNotice}</Alert>
      ) : null}
      <dl className="m-0 grid gap-3 md:grid-cols-2">
        {words.map((entry) => (
          <div key={entry.label} className="flex flex-col gap-1">
            <dt className="text-sm text-muted-foreground">{entry.label}</dt>
            <dd className={`m-0 ${WRAP}`}>{entry.text}</dd>
          </div>
        ))}
      </dl>
      {error ? (
        <Alert variant="destructive" role="alert">
          {error}
        </Alert>
      ) : null}
      {canDecide ? (
        rejecting ? (
          <div className="flex flex-col gap-3">
            <Field>
              <FieldLabel htmlFor={`${id}-note`}>
                {TEXT_EDITS.queue.noteLabel}
              </FieldLabel>
              <Textarea
                id={`${id}-note`}
                value={note}
                maxLength={2000}
                aria-describedby={`${id}-help`}
                onChange={(event) => setNote(event.currentTarget.value)}
              />
              <p
                id={`${id}-help`}
                className="m-0 text-sm text-muted-foreground"
              >
                {TEXT_EDITS.queue.noteHelp}
              </p>
            </Field>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="destructive"
                disabled={busy || note.trim() === ""}
                onClick={() => decide({ decision: "reject", note })}
              >
                {busy
                  ? TEXT_EDITS.queue.buttons.working
                  : TEXT_EDITS.queue.buttons.sendRejection}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setRejecting(false);
                  setError(null);
                }}
              >
                {TEXT_EDITS.queue.buttons.cancel}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              disabled={busy || edit.live === null}
              onClick={() => decide({ decision: "approve" })}
            >
              {busy
                ? TEXT_EDITS.queue.buttons.working
                : TEXT_EDITS.queue.buttons.approve}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setRejecting(true)}
            >
              {TEXT_EDITS.queue.buttons.reject}
            </Button>
          </div>
        )
      ) : null}
    </article>
  );
}
