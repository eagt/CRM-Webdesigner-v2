"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition, useCallback } from "react";
import authStyles from "../auth/auth.module.css";
import { MAX_COMMENT_LENGTH } from "./comments-limits";
import type { AddNoteOutcome, ProjectNote } from "./notes";
import { CardHead } from "./CardHead";
import { NOTES_BOX_ID, REVIEW, ROLE_LABEL } from "./strings";
import { FormMessage, type FormMessageState } from "./FormMessage";
import styles from "./review.module.css";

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
  const [message, setMessage] = useState<FormMessageState | null>(null);
  const closeMessage = useCallback(() => setMessage(null), []);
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
              setMessage({ kind: "status", text: T.added, id: Date.now() });
              router.refresh();
            } else {
              setMessage({
                kind: "error",
                text: T.failure[out.code],
                id: Date.now(),
              });
            }
          });
        }}
      >
        <div className={authStyles.field}>
          <label htmlFor={NOTES_BOX_ID} className={authStyles.label}>
            {T.label}
          </label>
          <textarea
            id={NOTES_BOX_ID}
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
      <FormMessage message={message} onClose={closeMessage} />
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
                <CardHead
                  createdAt={note.createdAt}
                  label={REVIEW.cardLabel.note}
                  who={
                    note.authorId === viewerId
                      ? `${role} (${REVIEW.you})`
                      : role
                  }
                />
                <p className={styles.body}>{note.body}</p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
