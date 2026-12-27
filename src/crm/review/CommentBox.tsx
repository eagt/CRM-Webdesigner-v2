"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ReviewActions } from "./CommentsPanel";
import { MAX_COMMENT_LENGTH } from "./comments-limits";
import { REVIEW } from "./strings";
import { FormMessage, useFormMessage } from "./FormMessage";
import { FLOATING, QUOTE } from "./review-ui";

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
      className={FLOATING}
      style={
        position
          ? ({
              "--box-left": `${position.left}px`,
              "--box-top": `${position.top}px`,
            } as React.CSSProperties)
          : undefined
      }
      onKeyDown={(event) => {
        // The Section list opens in a popup outside this box: Escape there
        // closes the list, not the box.
        if (
          event.key === "Escape" &&
          event.currentTarget.contains(event.target as Node)
        ) {
          onCancel();
        }
      }}
    >
      <p id={`${ids}-t`} className="m-0 font-bold [overflow-wrap:anywhere]">
        {title}
      </p>
      {place.quote ? (
        <blockquote className={QUOTE}>“{place.quote}”</blockquote>
      ) : null}
      <form onSubmit={send} className="grid grid-cols-[minmax(0,1fr)] gap-3">
        {choices ? (
          <Field>
            <FieldLabel htmlFor={`${ids}-section`}>
              {REVIEW.box.sectionLabel}
            </FieldLabel>
            <Select
              items={[
                { value: "", label: REVIEW.wholeSite },
                ...choices.map((c) => ({ value: c.id, label: c.label })),
              ]}
              value={chosen}
              onValueChange={(value) => setChosen(String(value ?? ""))}
            >
              <SelectTrigger id={`${ids}-section`} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">{REVIEW.wholeSite}</SelectItem>
                {choices.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
        <Field>
          <FieldLabel htmlFor={`${ids}-body`}>{REVIEW.bodyLabel}</FieldLabel>
          <Textarea
            id={`${ids}-body`}
            rows={4}
            maxLength={MAX_COMMENT_LENGTH}
            required
            autoFocus
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
        <FormMessage message={message} onClose={close} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending || body.trim() === ""}>
            {pending ? REVIEW.sending : REVIEW.send}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            {REVIEW.cancel}
          </Button>
        </div>
      </form>
    </section>
  );
}
