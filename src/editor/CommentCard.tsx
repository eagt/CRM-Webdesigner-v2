"use client";

import { useId, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import type { CommentThread } from "@/crm/review/comments";
import { BODY, HINT, META, QUOTE } from "@/crm/review/review-ui";
import { ROLE_LABEL } from "@/crm/review/strings";
import { BUTTONS } from "./editor-ui";
import { UI } from "./strings";

export interface CommentActions {
  reply: (request: unknown) => Promise<{ ok: boolean }>;
  resolve: (request: unknown) => Promise<{ ok: boolean }>;
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/**
 * The small box of one comment, shown on the preview under the words it is
 * about: who and when, the words, the comment, its replies and the buttons
 * Resolve, Reply and Cancel. Cancel (or Escape) only closes the box. Nothing
 * is deleted: a comment is resolved, which is one change.
 */
export function CommentCard({
  thread,
  number,
  companyId,
  actions,
  sectionGone,
  sentReplies,
  onReplied,
  onResolved,
  onClose,
}: {
  thread: CommentThread;
  number: number;
  companyId: string;
  actions: CommentActions;
  /** Whether the section of the comment is gone from the site. */
  sectionGone: boolean;
  /** Replies sent from here, shown at once (the page is not read again). */
  sentReplies: readonly string[];
  onReplied: (body: string) => void;
  onResolved: (id: string) => void;
  onClose: () => void;
}) {
  const ids = useId();
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [replying, setReplying] = useState(false);
  const [reply, setReply] = useState("");

  function run(job: () => Promise<{ ok: boolean }>, done: () => void) {
    start(async () => {
      const out = await job().catch(() => ({ ok: false }));
      if (out.ok) {
        setProblem(null);
        done();
      } else {
        setProblem(UI.comments.failure);
      }
    });
  }

  const replyCount = thread.replies.length + sentReplies.length;
  return (
    <Card
      size="sm"
      role="dialog"
      aria-modal="false"
      aria-label={UI.comments.cardLabel(number)}
      // The arrow points up at the words; the Card clips, so it must not.
      className="relative gap-2 overflow-visible px-3 shadow-lg ring-2 ring-primary [overflow-wrap:anywhere] before:absolute before:-top-2 before:left-[var(--arrow-left,24px)] before:size-3 before:rotate-45 before:border-s-2 before:border-t-2 before:border-primary before:bg-card before:content-['']"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <strong className="text-card-foreground">
        {UI.comments.pinNumber(number)}
      </strong>
      <p className={META}>
        <strong className="text-card-foreground">
          {thread.authorRole ? ROLE_LABEL[thread.authorRole] : "Someone"}
        </strong>
        {" · "}
        <time dateTime={thread.createdAt}>
          {dateFormat.format(new Date(thread.createdAt))} UTC
        </time>
      </p>
      {thread.quote ? (
        <blockquote className={QUOTE}>“{thread.quote}”</blockquote>
      ) : null}
      <p className={`${BODY} font-semibold`}>{thread.body}</p>
      {thread.sectionId === null ? (
        <p className={HINT}>{UI.comments.wholeSite}</p>
      ) : null}
      {sectionGone ? <p className={HINT}>{UI.comments.goneSection}</p> : null}
      {replyCount > 0 ? (
        <ul
          className="m-0 ps-4 [overflow-wrap:anywhere]"
          aria-label={UI.comments.replies(replyCount)}
        >
          {thread.replies.map((r) => (
            <li key={r.id}>{r.body}</li>
          ))}
          {sentReplies.map((body, i) => (
            <li key={`sent-${i}`}>{body}</li>
          ))}
        </ul>
      ) : null}
      {replying ? (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const body = reply;
            run(
              () => actions.reply({ companyId, parentId: thread.id, body }),
              () => {
                onReplied(body.trim());
                setReply("");
                setReplying(false);
              },
            );
          }}
        >
          <Field className="min-w-0 gap-1">
            <FieldLabel htmlFor={`${ids}-r`} className="font-bold">
              {UI.comments.replyLabel}
            </FieldLabel>
            <Textarea
              id={`${ids}-r`}
              rows={3}
              autoFocus
              value={reply}
              onChange={(event) => setReply(event.target.value)}
            />
          </Field>
          <Button
            type="submit"
            variant="secondary"
            disabled={pending || reply.trim() === ""}
          >
            {UI.comments.sendReply}
          </Button>
        </form>
      ) : null}
      {problem ? (
        <Alert variant="destructive" role="alert">
          {problem}
        </Alert>
      ) : null}
      <div className={BUTTONS}>
        <Button
          type="button"
          disabled={pending}
          onClick={() =>
            run(
              () =>
                actions.resolve({
                  companyId,
                  commentId: thread.id,
                  resolved: true,
                }),
              () => onResolved(thread.id),
            )
          }
        >
          {UI.comments.resolve}
        </Button>
        <Button
          type="button"
          variant="outline"
          aria-expanded={replying}
          onClick={() => setReplying((on) => !on)}
        >
          {UI.comments.reply}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          {UI.comments.cancel}
        </Button>
      </div>
    </Card>
  );
}
