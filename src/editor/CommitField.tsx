"use client";

import { useId, useRef, useState, type ReactNode, type Ref } from "react";
import styles from "./editor.module.css";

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
  const noteId = `${id}-note`;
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
  const Tag = multiline ? "textarea" : "input";
  const described = error !== "" || help ? noteId : undefined;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <Tag
        id={id}
        ref={inputRef}
        className={multiline ? styles.textarea : styles.input}
        value={text}
        {...(multiline ? { rows } : { type, inputMode })}
        spellCheck={inputMode === "url" ? false : undefined}
        autoComplete="off"
        aria-invalid={error !== "" || undefined}
        aria-describedby={described}
        onChange={(event) => {
          const next = event.target.value;
          const problem = onCommit(next);
          if (problem === null) changed.current = true;
          setTyped({
            text: next,
            seen: problem === null ? next : value,
            error: problem ?? "",
          });
        }}
        onBlur={() => {
          if (changed.current && error === "") onDone?.(text);
          changed.current = false;
        }}
      />
      {described ? (
        <div id={noteId}>
          {error !== "" ? <p className={styles.errorText}>{error}</p> : null}
          {help ? <p className={styles.help}>{help}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
