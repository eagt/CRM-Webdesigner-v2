"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import authStyles from "../auth/auth.module.css";
import type { ReviewActions } from "./CommentsPanel";
import { MAX_COMMENT_LENGTH } from "./comments-limits";
import { REVIEW } from "./strings";
import { FormMessage, useFormMessage } from "./FormMessage";
import styles from "./review.module.css";

export interface CommentPlace {
  sectionId: string | null;
  point: { x: number; y: number } | null;
  quote: string | null;
}

/**
 * The box for writing a comment (X.25 Part B). On a tablet or wider it floats
 * beside what was picked (its place is set by `--box-left` and `--box-top`);
 * on a phone it is a sheet fixed to the bottom. With `choices` it also has a
 * drop-down of sections; without, the place is already known.
 */
export function CommentBox({
  title,
  place,
  companyId,
  siteId,
  shownVersion,
  actions,
  position,
  choices,
  onSent,
  onCancel,
}: {
  /** What the comment is about, in words: `Link “Get Started”`, or a section's name. */
  title: string;
  place: CommentPlace;
  companyId: string;
  siteId: string;
  shownVersion: number;
  actions: ReviewActions;
  position: { left: number; top: number } | null;
  /** When given, the box asks which section the comment is about (The whole site first). */
  choices?: { id: string; label: string }[];
  onSent: () => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const { message, show, close } = useFormMessage();
  const [chosen, setChosen] = useState<string>("");
  const ids = useId();
  const sectionId = choices ? chosen || null : place.sectionId;

  function send(event: React.FormEvent) {
    event.preventDefault();
    start(async () => {
      const out = await actions.add({
        companyId,
        siteId,
        version: shownVersion,
        sectionId,
        point: sectionId ? place.point : null,
        ...(sectionId && place.quote ? { quote: place.quote } : {}),
        body,
      });
      if (out.ok) {
        onSent();
        router.refresh();
      } else {
        show("error", REVIEW.failure[out.code]);
      }
    });
  }

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${ids}-t`}
      className={styles.floating}
      style={
        position
          ? ({
              "--box-left": `${position.left}px`,
              "--box-top": `${position.top}px`,
            } as React.CSSProperties)
          : undefined
      }
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <p id={`${ids}-t`} className={styles.target}>
        {title}
      </p>
      {place.quote ? (
        <blockquote className={styles.quote}>“{place.quote}”</blockquote>
      ) : null}
      <form onSubmit={send} className={authStyles.form}>
        {choices ? (
          <div className={authStyles.field}>
            <label htmlFor={`${ids}-section`} className={authStyles.label}>
              {REVIEW.box.sectionLabel}
            </label>
            <select
              id={`${ids}-section`}
              className={authStyles.control}
              value={chosen}
              onChange={(e) => setChosen(e.target.value)}
            >
              <option value="">{REVIEW.wholeSite}</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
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
            autoFocus
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        <FormMessage message={message} onClose={close} />
        <div className={styles.composeActions}>
          <button
            type="submit"
            className={authStyles.primaryButton}
            disabled={pending || body.trim() === ""}
          >
            {pending ? REVIEW.sending : REVIEW.send}
          </button>
          <button
            type="button"
            className={authStyles.secondaryButton}
            onClick={onCancel}
          >
            {REVIEW.cancel}
          </button>
        </div>
      </form>
    </section>
  );
}
