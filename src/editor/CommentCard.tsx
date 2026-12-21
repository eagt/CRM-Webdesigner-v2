"use client";

import { useId, useState, useTransition } from "react";
import authStyles from "@/crm/auth/auth.module.css";
import type { CommentThread } from "@/crm/review/comments";
import { ROLE_LABEL } from "@/crm/review/strings";
import { UI } from "./strings";
import styles from "./editor.module.css";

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
    <section
      role="dialog"
      aria-modal="false"
      aria-label={UI.comments.cardLabel(number)}
      className={styles.commentCard}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <strong>{UI.comments.pinNumber(number)}</strong>
      <p className={styles.commentMeta}>
        <strong>
          {thread.authorRole ? ROLE_LABEL[thread.authorRole] : "Someone"}
        </strong>
        {" · "}
        <time dateTime={thread.createdAt}>
          {dateFormat.format(new Date(thread.createdAt))} UTC
        </time>
      </p>
      {thread.quote ? (
        <blockquote className={styles.commentQuote}>
          “{thread.quote}”
        </blockquote>
      ) : null}
      <p className={styles.commentBody}>{thread.body}</p>
      {thread.sectionId === null ? (
        <p className={styles.commentHint}>{UI.comments.wholeSite}</p>
      ) : null}
      {sectionGone ? (
        <p className={styles.commentHint}>{UI.comments.goneSection}</p>
      ) : null}
      {replyCount > 0 ? (
        <ul
          className={styles.commentReplies}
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
          className={authStyles.form}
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
          <div className={authStyles.field}>
            <label htmlFor={`${ids}-r`} className={authStyles.label}>
              {UI.comments.replyLabel}
            </label>
            <textarea
              id={`${ids}-r`}
              className={authStyles.control}
              rows={3}
              autoFocus
              value={reply}
              onChange={(event) => setReply(event.target.value)}
            />
          </div>
          <button
            type="submit"
            className={authStyles.secondaryButton}
            disabled={pending || reply.trim() === ""}
          >
            {UI.comments.sendReply}
          </button>
        </form>
      ) : null}
      {problem ? (
        <p role="alert" className={authStyles.error}>
          {problem}
        </p>
      ) : null}
      <div className={styles.commentActions}>
        <button
          type="button"
          className={authStyles.primaryButton}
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
        </button>
        <button
          type="button"
          className={authStyles.secondaryButton}
          aria-expanded={replying}
          onClick={() => setReplying((on) => !on)}
        >
          {UI.comments.reply}
        </button>
        <button
          type="button"
          className={authStyles.secondaryButton}
          onClick={onClose}
        >
          {UI.comments.cancel}
        </button>
      </div>
    </section>
  );
}
