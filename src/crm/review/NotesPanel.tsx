"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import authStyles from "../auth/auth.module.css";
import { MAX_COMMENT_LENGTH } from "./comments-limits";
import type { AddNoteOutcome, ProjectNote } from "./notes";
import { REVIEW, ROLE_LABEL } from "./strings";
import styles from "./review.module.css";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/** The project's notes and the form to add one (P6.3). */
export function NotesPanel({
  projectId,
  notes,
  viewerId,
  add,
}: {
  projectId: string;
  notes: ProjectNote[];
  viewerId: string;
  add: (request: unknown) => Promise<AddNoteOutcome>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const [message, setMessage] = useState<{
    kind: "error" | "status";
    text: string;
  } | null>(null);
  const id = useId();
  const T = REVIEW.notes;

  return (
    <section aria-labelledby={`${id}-h`} className={styles.panel}>
      <h2 id={`${id}-h`} className={styles.heading}>
        {T.heading}
      </h2>
      <p className={authStyles.hint}>{T.intro}</p>
      <form
        className={authStyles.form}
        onSubmit={(event) => {
          event.preventDefault();
          start(async () => {
            const out = await add({ projectId, body });
            if (out.ok) {
              setBody("");
              setMessage({ kind: "status", text: T.added });
              router.refresh();
            } else {
              setMessage({ kind: "error", text: T.failure[out.code] });
            }
          });
        }}
      >
        <div className={authStyles.field}>
          <label htmlFor={`${id}-b`} className={authStyles.label}>
            {T.label}
          </label>
          <textarea
            id={`${id}-b`}
            className={authStyles.control}
            rows={3}
            maxLength={MAX_COMMENT_LENGTH}
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        <button
          type="submit"
          className={authStyles.primaryButton}
          disabled={pending || body.trim() === ""}
        >
          {pending ? T.sending : T.send}
        </button>
      </form>
      {message ? (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={
            message.kind === "error" ? authStyles.error : authStyles.success
          }
        >
          {message.text}
        </p>
      ) : null}
      {notes.length === 0 ? (
        <p className={authStyles.hint}>{T.none}</p>
      ) : (
        <ol className={styles.threads}>
          {notes.map((note) => {
            const role = note.authorRole
              ? ROLE_LABEL[note.authorRole]
              : "Someone";
            return (
              <li key={note.id} className={styles.thread}>
                <p className={styles.meta}>
                  <strong>
                    {note.authorId === viewerId
                      ? `${role} (${REVIEW.you})`
                      : role}
                  </strong>
                  {" · "}
                  <time dateTime={note.createdAt}>
                    {dateFormat.format(new Date(note.createdAt))} UTC
                  </time>
                </p>
                <p className={styles.body}>{note.body}</p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
