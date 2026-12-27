"use client";

import { useId, useRef, useState, type ReactNode, type Ref } from "react";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FIELD, LABEL } from "./editor-ui";

export interface CommitFieldProps {
  label: string;
  /** What the draft holds now. */
  value: string;
  multiline?: boolean;
  /** Help that is part of the field's description (not announced by itself). */
  help?: ReactNode;
  /**
   * Called on every change. Returns a problem in words when the draft refused
   * the text, or `null` when it took it. A refused text stays in the field so
   * the person can mend it; the draft keeps its last good value.
   */
  onCommit: (text: string) => string | null;
  /** Called when the field is left after an accepted change. */
  onDone?: (text: string) => void;
  inputMode?: "url" | "text";
  /** The kind of one-line field (P8.5a): a date or a number. Default text. */
  type?: "text" | "date" | "number";
  /** Rows of a multiline field (default 3). */
  rows?: number;
  inputRef?: Ref<HTMLInputElement & HTMLTextAreaElement>;
  /**
   * Whether the draft's `value` is what `text` stands for, so the field keeps
   * the text being typed (P8.5a: "a, b, " stands for the tags "a, b").
   * Default: the same text, trimmed.
   */
  same?: (text: string, value: string) => boolean;
}

/**
 * A text field that edits the draft as you type (P4.9). The text lives here
 * so a half-typed or refused value is not lost; when the draft changes under
 * the field (undo, restore, another page) it starts again from the draft.
 */
export function CommitField(props: CommitFieldProps) {
  const { label, value, multiline, help, onCommit, onDone, inputMode } = props;
  const { type = "text", rows = 3, inputRef, same } = props;
  const id = useId();
  const [typed, setTyped] = useState({ text: value, seen: value, error: "" });
  let { text, error } = typed;
  if (typed.seen !== value) {
    // Our own accepted change comes back trimmed: keep what is being typed.
    const ours =
      (same ? same(text, value) : value === text.trim()) && error === "";
    if (!ours) {
      text = value;
      error = "";
    }
    setTyped({ text, seen: value, error });
  }
  const changed = useRef(false);
  const errorId = `${id}-error`;
  const helpId = `${id}-help`;
  const described =
    [error !== "" ? errorId : "", help ? helpId : ""]
      .filter(Boolean)
      .join(" ") || undefined;
  const shared = {
    id,
    value: text,
    autoComplete: "off",
    "aria-invalid": error !== "" || undefined,
    "aria-describedby": described,
    onBlur: () => {
      if (changed.current && error === "") onDone?.(text);
      changed.current = false;
    },
  } as const;
  const commit = (next: string) => {
    const problem = onCommit(next);
    if (problem === null) changed.current = true;
    setTyped({
      text: next,
      seen: problem === null ? next : value,
      error: problem ?? "",
    });
  };

  return (
    <Field className={FIELD}>
      <FieldLabel htmlFor={id} className={LABEL}>
        {label}
      </FieldLabel>
      {multiline ? (
        <Textarea
          {...shared}
          ref={inputRef as Ref<HTMLTextAreaElement>}
          rows={rows}
          onChange={(event) => commit(event.target.value)}
        />
      ) : (
        <Input
          {...shared}
          ref={inputRef as Ref<HTMLInputElement>}
          type={type}
          inputMode={inputMode}
          spellCheck={inputMode === "url" ? false : undefined}
          onChange={(event) => commit(event.target.value)}
        />
      )}
      {error !== "" ? (
        <FieldError id={errorId} role={undefined}>
          {error}
        </FieldError>
      ) : null}
      {help ? <FieldDescription id={helpId}>{help}</FieldDescription> : null}
    </Field>
  );
}
