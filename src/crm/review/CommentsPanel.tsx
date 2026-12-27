"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { SectionTitle } from "../PageFrame";
import type { AddOutcome, CommentThread, ResolveOutcome } from "./comments";
import type { ReviewMode } from "../portal/review-modes";
import { MAX_COMMENT_LENGTH } from "./comments-limits";
import { CardHead } from "./CardHead";
import { REVIEW, ROLE_LABEL } from "./strings";
import { FormMessage, useFormMessage } from "./FormMessage";
import {
  BODY,
  CARD_LIST,
  HINT,
  PANEL,
  QUOTE,
  ReviewCard,
  SUBTITLE,
  SUMMARY,
  META,
} from "./review-ui";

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
    <section aria-labelledby={`${ids}-h`} className={PANEL}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <SectionTitle id={`${ids}-h`}>{REVIEW.heading}</SectionTitle>
        {mode === "ui" && props.onWholeSite ? (
          <Button type="button" variant="outline" onClick={props.onWholeSite}>
            {REVIEW.wholeSiteButton}
          </Button>
        ) : null}
      </div>
      <p className={HINT}>{REVIEW.intro}</p>

      {threads.length === 0 ? (
        <p className={HINT}>{REVIEW.noComments}</p>
      ) : null}
      {open.length > 0 ? (
        <>
          <h3 className={SUBTITLE}>{REVIEW.openHeading}</h3>
          <ol className={CARD_LIST}>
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
        <details>
          <summary className={SUMMARY}>
            {REVIEW.resolvedHeading(done.length)}
          </summary>
          <ol className={`${CARD_LIST} mt-2`}>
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
    <ReviewCard
      ref={card}
      data-resolved={isResolved || undefined}
      aria-current={isOpen ? "true" : undefined}
    >
      <CardHead
        createdAt={thread.createdAt}
        version={thread.version}
        label={REVIEW.cardLabel.comment}
        who={who(thread.authorId, thread.authorRole, viewerId)}
      />
      <p className={META}>
        {pin !== undefined ? <span>{REVIEW.pin(pin)}: </span> : null}
        {place}
      </p>
      {thread.quote ? (
        <blockquote className={QUOTE}>“{thread.quote}”</blockquote>
      ) : null}
      <p className={BODY}>{thread.body}</p>
      {thread.replies.length > 0 ? (
        <ul
          className="m-0 grid list-none gap-2 border-s-[3px] border-border p-0 ps-3"
          aria-label={REVIEW.replies(thread.replies.length)}
        >
          {thread.replies.map((r) => (
            <li key={r.id}>
              <CardHead
                createdAt={r.createdAt}
                label={REVIEW.cardLabel.reply}
                who={who(r.authorId, r.authorRole, viewerId)}
              />
              <p className={BODY}>{r.body}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {isResolved ? (
        <p className={HINT}>
          {REVIEW.resolvedBy(
            thread.resolvedByRole
              ? ROLE_LABEL[thread.resolvedByRole]
              : "someone",
          )}{" "}
          ·{" "}
          <time dateTime={thread.resolvedAt!}>{when(thread.resolvedAt!)}</time>
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {canShow ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => onShow(thread)}
          >
            {REVIEW.showOnPage}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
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
        </Button>
      </div>
      <details>
        <summary className={SUMMARY}>{REVIEW.reply}</summary>
        <form
          className="mt-2 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            run(() =>
              actions.reply({ companyId, parentId: thread.id, body: reply }),
            );
          }}
        >
          <Field>
            <FieldLabel htmlFor={`${id}-r`}>{REVIEW.replyLabel}</FieldLabel>
            <Textarea
              id={`${id}-r`}
              rows={3}
              maxLength={MAX_COMMENT_LENGTH}
              required
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={pending || reply.trim() === ""}>
            {REVIEW.sendReply}
          </Button>
        </form>
      </details>
      <FormMessage message={message} onClose={close} />
    </ReviewCard>
  );
}
