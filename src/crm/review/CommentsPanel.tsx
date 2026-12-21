"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import authStyles from "../auth/auth.module.css";
import type { AddOutcome, CommentThread, ResolveOutcome } from "./comments";
import type { ReviewMode } from "../portal/review-modes";
import { MAX_COMMENT_LENGTH } from "./comments-limits";
import { CardHead } from "./CardHead";
import { REVIEW, ROLE_LABEL } from "./strings";
import { FormMessage, useFormMessage } from "./FormMessage";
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
  companyId: string;
  siteId: string;
  /** The version of the site being looked at: a new comment is about it. */
  shownVersion: number;
  threads: CommentThread[];
  sections: SectionChoice[];
  viewerId: string;
  actions: ReviewActions;
  /** Check UI shows the whole-site button; Check Functionality does not (X.25 Part B). */
  mode?: ReviewMode;
  /** Open the box for a comment about the whole site. */
  onWholeSite?: () => void;
  /** Open the thread's place on the page. */
  onShow: (thread: CommentThread) => void;
  /** Pin numbers of the open threads that have a point, by thread id. */
  pinNumbers: ReadonlyMap<string, number>;
  /** The comment opened from the page (a click on its number): marked and brought into view. */
  openThreadId?: string | null;
  /**
   * Bring the opened card into view (default). Off after Show on the Page:
   * the page has just been scrolled up to the place, and must stay there.
   */
  scrollOpenCard?: boolean;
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

/** The threads (P6.2). Writing a comment is the box beside the preview (`CommentBox`). */
export function CommentsPanel(props: CommentsPanelProps) {
  const {
    companyId,
    shownVersion,
    threads,
    sections,
    viewerId,
    actions,
    mode = "ui",
  } = props;
  const ids = useId();

  const sectionLabel = (thread: CommentThread): string => {
    if (!thread.sectionId) return REVIEW.wholeSite;
    return (
      sections.find((s) => s.id === thread.sectionId)?.label ??
      REVIEW.sectionGone
    );
  };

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

      {threads.length === 0 ? (
        <p className={authStyles.hint}>{REVIEW.noComments}</p>
      ) : null}
      {open.length > 0 ? (
        <>
          <h3 className={styles.subheading}>{REVIEW.openHeading}</h3>
          <ol className={`${styles.threads} ${styles.commentThreads}`}>
            {open.map((thread) => (
              <Thread
                key={thread.id}
                thread={thread}
                viewerId={viewerId}
                companyId={companyId}
                shownVersion={shownVersion}
                place={sectionLabel(thread)}
                pin={props.pinNumbers.get(thread.id)}
                isOpen={props.openThreadId === thread.id}
                scrollOpen={props.scrollOpenCard ?? true}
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
          <ol className={`${styles.threads} ${styles.commentThreads}`}>
            {done.map((thread) => (
              <Thread
                key={thread.id}
                thread={thread}
                viewerId={viewerId}
                companyId={companyId}
                shownVersion={shownVersion}
                place={sectionLabel(thread)}
                pin={props.pinNumbers.get(thread.id)}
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
  companyId,
  shownVersion,
  place,
  pin,
  actions,
  onShow,
  canShow,
  isOpen = false,
  scrollOpen = true,
}: {
  thread: CommentThread;
  viewerId: string;
  companyId: string;
  shownVersion: number;
  place: string;
  pin?: number;
  actions: ReviewActions;
  onShow: (thread: CommentThread) => void;
  canShow: boolean;
  isOpen?: boolean;
  scrollOpen?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [reply, setReply] = useState("");
  const { message, show, close } = useFormMessage();
  const id = useId();
  const isResolved = thread.resolvedAt !== null;
  const card = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isOpen && scrollOpen) {
      card.current?.scrollIntoView({ block: "nearest" });
    }
    // Only a change of the open card moves the page, not the flag alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  function run(job: () => Promise<{ ok: boolean; code?: string }>) {
    start(async () => {
      const out = await job();
      if (out.ok) {
        close();
        setReply("");
        router.refresh();
      } else {
        const code = (out.code ?? "failed") as keyof typeof REVIEW.failure;
        show("error", REVIEW.failure[code] ?? REVIEW.failure.failed);
      }
    });
  }

  return (
    <li
      ref={card}
      className={styles.thread}
      data-resolved={isResolved || undefined}
      aria-current={isOpen ? "true" : undefined}
    >
      <CardHead
        createdAt={thread.createdAt}
        version={thread.version}
        label={REVIEW.cardLabel.comment}
        who={who(thread.authorId, thread.authorRole, viewerId)}
      />
      <p className={styles.place}>
        {pin !== undefined ? <span>{REVIEW.pin(pin)}: </span> : null}
        {place}
      </p>
      {thread.quote ? (
        <blockquote className={styles.quote}>“{thread.quote}”</blockquote>
      ) : null}
      <p className={styles.body}>{thread.body}</p>
      {thread.replies.length > 0 ? (
        <ul
          className={styles.replies}
          aria-label={REVIEW.replies(thread.replies.length)}
        >
          {thread.replies.map((r) => (
            <li key={r.id}>
              <CardHead
                createdAt={r.createdAt}
                label={REVIEW.cardLabel.reply}
                who={who(r.authorId, r.authorRole, viewerId)}
              />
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
                companyId,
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
              actions.reply({ companyId, parentId: thread.id, body: reply }),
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
      <FormMessage message={message} onClose={close} />
    </li>
  );
}
