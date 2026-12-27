"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { SectionTitle } from "../PageFrame";
import { MAX_COMMENT_LENGTH } from "./comments-limits";
import type { AddNoteOutcome, CompanyNote } from "./notes";
import { CardHead } from "./CardHead";
import { NOTES_BOX_ID, REVIEW, ROLE_LABEL } from "./strings";
import { FormMessage, type FormMessageState } from "./FormMessage";
import { BODY, CARD_LIST, HINT, PANEL, ReviewCard } from "./review-ui";

/** The company's notes and the form to add one (P6.3). */
export function NotesPanel({
  companyId,
  notes,
  viewerId,
  add,
}: {
  companyId: string;
  notes: CompanyNote[];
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
    <section aria-labelledby={`${id}-h`} className={PANEL}>
      <SectionTitle id={`${id}-h`}>{T.heading}</SectionTitle>
      <p className={HINT}>{T.intro}</p>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          start(async () => {
            const out = await add({ companyId, body });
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
        <Field>
          <FieldLabel htmlFor={NOTES_BOX_ID}>{T.label}</FieldLabel>
          <Textarea
            id={NOTES_BOX_ID}
            rows={3}
            maxLength={MAX_COMMENT_LENGTH}
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
        <div>
          <Button type="submit" disabled={pending || body.trim() === ""}>
            {pending ? T.sending : T.send}
          </Button>
        </div>
      </form>
      <FormMessage message={message} onClose={closeMessage} />
      {notes.length === 0 ? (
        <p className={HINT}>{T.none}</p>
      ) : (
        <ol className={CARD_LIST}>
          {notes.map((note) => {
            const role = note.authorRole
              ? ROLE_LABEL[note.authorRole]
              : "Someone";
            return (
              <ReviewCard key={note.id}>
                <CardHead
                  createdAt={note.createdAt}
                  label={REVIEW.cardLabel.note}
                  who={
                    note.authorId === viewerId
                      ? `${role} (${REVIEW.you})`
                      : role
                  }
                />
                <p className={BODY}>{note.body}</p>
              </ReviewCard>
            );
          })}
        </ol>
      )}
    </section>
  );
}
