"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition, useCallback } from "react";
import authStyles from "../auth/auth.module.css";
import type { AddOutcome, CommentThread, ResolveOutcome } from "./comments";
import type { ReviewMode } from "../portal/review-modes";
import { MAX_COMMENT_LENGTH } from "./comments-limits";
import { REVIEW, ROLE_LABEL } from "./strings";
import { FormMessage, type FormMessageState } from "./FormMessage";
import styles from "./review.module.css";

export interface SectionChoice {
  id: string;
  /** `Home page: Top banner, "Design that gets remembered"`. */
  label: string;
  pageSlug: string;
}

export interface ReviewActions {
  add: (request: unknown) => Promise<AddOutcome>;
  reply: (request: unknown) => Promise<AddOutcome>;
  resolve: (request: unknown) => Promise<ResolveOutcome>;
}

export interface CommentsPanelProps {
  projectId: string;
  siteId: string;
  /** The version of the site being looked at: a new comment is about it. */
  shownVersion: number;
  threads: CommentThread[];
  sections: SectionChoice[];
  viewerId: string;
  actions: ReviewActions;
  selectedSectionId: string | null;
  point: { x: number; y: number } | null;
  /** The words underlined with Mark Up, quoted in the box (X.25 Part B). */
  quote?: string | null;
  /** What was clicked, named in the box: `Link “Get Started”` (X.25 Part B). */
  what?: string | null;
  /** Check UI shows the comment box; Check Functionality does not (X.25 Part B). */
  mode?: ReviewMode;
  /** On a phone the box is a sheet at the bottom, open only after a tap. */
  sheetOpen?: boolean;
  onSelectSection: (sectionId: string | null) => void;
  onClearPoint: () => void;
  /** Comment on the whole site: no place chosen. */
  onWholeSite?: () => void;
  /** Cancel: nothing is chosen and the sheet closes. */
  onCancel?: () => void;
  /** A comment was sent. */
  onSent?: () => void;
  /** Open the thread's place on the page. */
  onShow: (thread: CommentThread) => void;
  /** Pin numbers of the open threads that have a point, by thread id. */
  pinNumbers: ReadonlyMap<string, number>;
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const when = (iso: string) => `${dateFormat.format(new Date(iso))} UTC`;

function who(
  authorId: string,
  role: CommentThread["authorRole"],
  viewerId: string,
) {
  const label = role ? ROLE_LABEL[role] : "Someone";
  return authorId === viewerId ? `${label} (${REVIEW.you})` : label;
}

/** The comment form and the threads (P6.2, X.25 Part B). */
export function CommentsPanel(props: CommentsPanelProps) {
  const {
    projectId,
    siteId,
    shownVersion,
    threads,
    sections,
    viewerId,
    actions,
    selectedSectionId,
    point,
    quote = null,
    what = null,
    mode = "ui",
    sheetOpen = true,
  } = props;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const [message, setMessage] = useState<FormMessageState | null>(null);
  const closeMessage = useCallback(() => setMessage(null), []);
  const ids = useId();

  const sectionLabel = (thread: CommentThread): string => {
    if (!thread.sectionId) return REVIEW.wholeSite;
    return (
      sections.find((s) => s.id === thread.sectionId)?.label ??
      REVIEW.sectionGone
    );
  };

  function send(event: React.FormEvent) {
    event.preventDefault();
    start(async () => {
      const out = await actions.add({
        projectId,
        siteId,
        version: shownVersion,
        sectionId: selectedSectionId,
        point: selectedSectionId ? point : null,
        ...(selectedSectionId && quote ? { quote } : {}),
        body,
      });
      if (out.ok) {
        setBody("");
        if (props.onSent) props.onSent();
        else props.onClearPoint();
        setMessage({ kind: "status", text: REVIEW.sent, id: Date.now() });
        router.refresh();
      } else {
        setMessage({
          kind: "error",
          text: REVIEW.failure[out.code],
          id: Date.now(),
        });
      }
    });
  }

  const open = threads.filter((t) => t.resolvedAt === null);
  const done = threads.filter((t) => t.resolvedAt !== null);

  return (
    <section aria-labelledby={`${ids}-h`} className={styles.panel}>
      <div className={styles.panelHead}>
        <h2 id={`${ids}-h`} className={styles.heading}>
          {REVIEW.heading}
        </h2>
        {mode === "ui" && props.onWholeSite ? (
          <button
            type="button"
            className={authStyles.secondaryButton}
            onClick={props.onWholeSite}
          >
            {REVIEW.wholeSiteButton}
          </button>
        ) : null}
      </div>
      <p className={authStyles.hint}>{REVIEW.intro}</p>
      {mode === "ui" ? (
        <div
          className={styles.compose}
          data-open={sheetOpen ? "true" : "false"}
        >
          {what ? (
            <p className={styles.target}>{REVIEW.commentOn(what)}</p>
          ) : null}
          {quote ? (
            <div className={styles.quoted}>
              <blockquote className={styles.quote}>“{quote}”</blockquote>
              <button
                type="button"
                className={styles.textButton}
                onClick={props.onClearPoint}
              >
                {REVIEW.removeWords}
              </button>
            </div>
          ) : null}
          <form onSubmit={send} className={authStyles.form}>
            <div className={authStyles.field}>
              <label htmlFor={`${ids}-about`} className={authStyles.label}>
                {REVIEW.aboutLabel}
              </label>
              <select
                id={`${ids}-about`}
                className={authStyles.control}
                value={selectedSectionId ?? ""}
                onChange={(e) => props.onSelectSection(e.target.value || null)}
              >
                <option value="">{REVIEW.wholeSite}</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            {point && selectedSectionId && !quote ? (
              <p className={styles.pinNote}>
                {REVIEW.pinned}{" "}
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={props.onClearPoint}
                >
                  {REVIEW.removePin}
                </button>
              </p>
            ) : null}
            <div className={authStyles.field}>
              <label htmlFor={`${ids}-body`} className={authStyles.label}>
                {REVIEW.bodyLabel}
              </label>
              <textarea
                id={`${ids}-body`}
                className={authStyles.control}
                rows={4}
                maxLength={MAX_COMMENT_LENGTH}
                required
                value={body}
                aria-describedby={`${ids}-hint`}
                onChange={(e) => setBody(e.target.value)}
              />
              <p id={`${ids}-hint`} className={authStyles.hint}>
                {REVIEW.bodyHint(MAX_COMMENT_LENGTH)}
              </p>
            </div>
            <div className={styles.composeActions}>
              <button
                type="submit"
                className={authStyles.primaryButton}
                disabled={pending || body.trim() === ""}
              >
                {pending ? REVIEW.sending : REVIEW.send}
              </button>
              {props.onCancel ? (
                <button
                  type="button"
                  className={authStyles.secondaryButton}
                  onClick={props.onCancel}
                >
                  {REVIEW.cancel}
                </button>
              ) : null}
            </div>
          </form>
        </div>
      ) : null}
      <FormMessage message={message} onClose={closeMessage} />

      {threads.length === 0 ? (
        <p className={authStyles.hint}>{REVIEW.noComments}</p>
      ) : null}
      {open.length > 0 ? (
        <>
          <h3 className={styles.subheading}>{REVIEW.openHeading}</h3>
          <ol className={styles.threads}>
            {open.map((thread) => (
              <Thread
                key={thread.id}
                thread={thread}
                viewerId={viewerId}
                projectId={projectId}
                shownVersion={shownVersion}
                place={sectionLabel(thread)}
                pin={props.pinNumbers.get(thread.id)}
                actions={actions}
                onShow={props.onShow}
                canShow={
                  thread.sectionId !== null &&
                  sections.some((s) => s.id === thread.sectionId)
                }
              />
            ))}
          </ol>
        </>
      ) : null}
      {done.length > 0 ? (
        <details className={styles.resolvedBlock}>
          <summary>{REVIEW.resolvedHeading(done.length)}</summary>
          <ol className={styles.threads}>
            {done.map((thread) => (
              <Thread
                key={thread.id}
                thread={thread}
                viewerId={viewerId}
                projectId={projectId}
                shownVersion={shownVersion}
                place={sectionLabel(thread)}
                actions={actions}
                onShow={props.onShow}
                canShow={false}
              />
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}

function Thread({
  thread,
  viewerId,
  projectId,
  shownVersion,
  place,
  pin,
  actions,
  onShow,
  canShow,
}: {
  thread: CommentThread;
  viewerId: string;
  projectId: string;
  shownVersion: number;
  place: string;
  pin?: number;
  actions: ReviewActions;
  onShow: (thread: CommentThread) => void;
  canShow: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const isResolved = thread.resolvedAt !== null;

  function run(job: () => Promise<{ ok: boolean; code?: string }>) {
    start(async () => {
      const out = await job();
      if (out.ok) {
        setError(null);
        setReply("");
        router.refresh();
      } else {
        const code = (out.code ?? "failed") as keyof typeof REVIEW.failure;
        setError(REVIEW.failure[code] ?? REVIEW.failure.failed);
      }
    });
  }

  return (
    <li className={styles.thread} data-resolved={isResolved || undefined}>
      <p className={styles.meta}>
        <strong>{who(thread.authorId, thread.authorRole, viewerId)}</strong>
        {" · "}
        <time dateTime={thread.createdAt}>{when(thread.createdAt)}</time>
      </p>
      <p className={styles.place}>
        {pin !== undefined ? <span>{REVIEW.pin(pin)}: </span> : null}
        {place}
        {thread.version !== shownVersion
          ? ` (${REVIEW.onVersion(thread.version)})`
          : ""}
      </p>
      <p className={styles.body}>{thread.body}</p>
      {thread.replies.length > 0 ? (
        <ul
          className={styles.replies}
          aria-label={REVIEW.replies(thread.replies.length)}
        >
          {thread.replies.map((r) => (
            <li key={r.id}>
              <p className={styles.meta}>
                <strong>{who(r.authorId, r.authorRole, viewerId)}</strong>
                {" · "}
                <time dateTime={r.createdAt}>{when(r.createdAt)}</time>
              </p>
              <p className={styles.body}>{r.body}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {isResolved ? (
        <p className={authStyles.hint}>
          {REVIEW.resolvedBy(
            thread.resolvedByRole
              ? ROLE_LABEL[thread.resolvedByRole]
              : "someone",
          )}{" "}
          ·{" "}
          <time dateTime={thread.resolvedAt!}>{when(thread.resolvedAt!)}</time>
        </p>
      ) : null}
      <div className={styles.threadActions}>
        {canShow ? (
          <button
            type="button"
            className={authStyles.secondaryButton}
            onClick={() => onShow(thread)}
          >
            {REVIEW.showOnPage}
          </button>
        ) : null}
        <button
          type="button"
          className={authStyles.secondaryButton}
          disabled={pending}
          onClick={() =>
            run(() =>
              actions.resolve({
                projectId,
                commentId: thread.id,
                resolved: !isResolved,
              }),
            )
          }
        >
          {isResolved ? REVIEW.reopen : REVIEW.resolve}
        </button>
      </div>
      <details>
        <summary>{REVIEW.reply}</summary>
        <form
          className={authStyles.form}
          onSubmit={(event) => {
            event.preventDefault();
            run(() =>
              actions.reply({ projectId, parentId: thread.id, body: reply }),
            );
          }}
        >
          <div className={authStyles.field}>
            <label htmlFor={`${id}-r`} className={authStyles.label}>
              {REVIEW.replyLabel}
            </label>
            <textarea
              id={`${id}-r`}
              className={authStyles.control}
              rows={3}
              maxLength={MAX_COMMENT_LENGTH}
              required
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className={authStyles.primaryButton}
            disabled={pending || reply.trim() === ""}
          >
            {REVIEW.sendReply}
          </button>
        </form>
      </details>
      {error ? (
        <p role="alert" className={authStyles.error}>
          {error}
        </p>
      ) : null}
    </li>
  );
}
