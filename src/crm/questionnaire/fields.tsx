"use client";

import type { ReactNode } from "react";
import styles from "./questionnaire.module.css";
import { CHARACTERS, UI } from "./strings";

/**
 * Typing stops at the limit. Longer text that arrives in one go (a paste) is
 * kept, so nothing is cut off without the person seeing it.
 */
function limitedChange(
  control: HTMLInputElement | HTMLTextAreaElement,
  previous: string,
  max: number | undefined,
  onChange: (value: string) => void,
) {
  const next = control.value;
  if (
    max !== undefined &&
    next.length > max &&
    next.length === previous.length + 1
  ) {
    const caret = (control.selectionStart ?? next.length) - 1;
    control.value = previous;
    control.setSelectionRange(caret, caret);
    return;
  }
  onChange(next);
}

/**
 * Form controls shared by the steps. Each one has a visible label, an optional
 * hint and an error, wired with `aria-describedby` and `aria-invalid`. A field
 * is known by its key (`business.name`); its element id is `q-business-name`,
 * which the error summary links to.
 */

export function controlId(key: string): string {
  return `q-${key.replace(/\./g, "-")}`;
}

interface FieldShellProps {
  fieldKey: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  optional?: boolean;
  /** A character limit to count against, shown under the control. */
  limit?: Limit | undefined;
  children: (
    describedBy: string | undefined,
    error: string | undefined,
  ) => ReactNode;
}

interface Limit {
  max: number;
  value: string;
}

function FieldShell({
  fieldKey,
  label,
  hint,
  error,
  optional,
  limit,
  children,
}: FieldShellProps) {
  const id = controlId(fieldKey);
  const hintId = hint ? `${id}-hint` : undefined;
  // With a limit, the error follows the text: it gives the numbers while the
  // text is too long and goes once the text fits.
  const length = limit?.value.trim().length ?? 0;
  const over = limit !== undefined && length > limit.max;
  const reached = limit !== undefined && limit.value.length === limit.max;
  let shown = error;
  if (limit && error && length > 0) {
    shown = over ? CHARACTERS.over(length, limit.max) : undefined;
  }
  const errorId = shown ? `${id}-error` : undefined;
  const countId = limit ? `${id}-count` : undefined;
  const describedBy =
    [hintId, errorId, countId].filter(Boolean).join(" ") || undefined;

  let count = "";
  if (limit) {
    if (over && !shown) count = CHARACTERS.over(length, limit.max);
    else if (reached) count = CHARACTERS.reached(limit.max);
    else {
      count = CHARACTERS.count(over ? length : limit.value.length, limit.max);
    }
  }

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {optional ? (
          <span className={styles.optional}> ({UI.optional})</span>
        ) : null}
      </label>
      {hint ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {shown ? (
        <p id={errorId} className={styles.error}>
          {shown}
        </p>
      ) : null}
      {children(describedBy, shown)}
      {limit ? (
        <p id={countId} className={over ? styles.error : styles.hint}>
          {count}
        </p>
      ) : null}
      {limit ? (
        // Screen readers hear the limit, not every keystroke.
        <span className={styles.visuallyHidden} aria-live="polite">
          {reached || over ? count : ""}
        </span>
      ) : null}
    </div>
  );
}

interface TextFieldProps {
  /** Most characters allowed; counted under the control. */
  maxCharacters?: number;
  fieldKey: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  optional?: boolean;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "email" | "tel" | "url";
  autoComplete?: string;
  inputMode?: "text" | "email" | "tel" | "url";
}

export function TextField({
  fieldKey,
  label,
  hint,
  error,
  optional,
  value,
  onChange,
  type = "text",
  autoComplete,
  inputMode,
  maxCharacters,
}: TextFieldProps) {
  return (
    <FieldShell
      fieldKey={fieldKey}
      label={label}
      hint={hint}
      error={error}
      optional={optional}
      limit={
        maxCharacters === undefined ? undefined : { max: maxCharacters, value }
      }
    >
      {(describedBy, shown) => (
        <input
          id={controlId(fieldKey)}
          className={styles.control}
          type={type}
          value={value}
          autoComplete={autoComplete}
          inputMode={inputMode}
          aria-describedby={describedBy}
          aria-invalid={shown ? true : undefined}
          onChange={(event) =>
            limitedChange(event.target, value, maxCharacters, onChange)
          }
        />
      )}
    </FieldShell>
  );
}

interface TextAreaFieldProps {
  /** Most characters allowed; counted under the control. */
  maxCharacters?: number;
  fieldKey: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  optional?: boolean;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
}

export function TextAreaField({
  fieldKey,
  label,
  hint,
  error,
  optional,
  value,
  onChange,
  rows = 4,
  maxCharacters,
}: TextAreaFieldProps) {
  return (
    <FieldShell
      fieldKey={fieldKey}
      label={label}
      hint={hint}
      error={error}
      optional={optional}
      limit={
        maxCharacters === undefined ? undefined : { max: maxCharacters, value }
      }
    >
      {(describedBy, shown) => (
        <textarea
          id={controlId(fieldKey)}
          className={styles.control}
          rows={rows}
          value={value}
          aria-describedby={describedBy}
          aria-invalid={shown ? true : undefined}
          onChange={(event) =>
            limitedChange(event.target, value, maxCharacters, onChange)
          }
        />
      )}
    </FieldShell>
  );
}

interface SelectFieldProps {
  fieldKey: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
}

export function SelectField({
  fieldKey,
  label,
  hint,
  error,
  value,
  onChange,
  options,
}: SelectFieldProps) {
  return (
    <FieldShell fieldKey={fieldKey} label={label} hint={hint} error={error}>
      {(describedBy) => (
        <select
          id={controlId(fieldKey)}
          className={styles.control}
          value={value}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.value)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </FieldShell>
  );
}

// ---------------------------------------------------------------------------
// Groups of radios or checkboxes
// ---------------------------------------------------------------------------

interface ChoiceGroupProps {
  fieldKey: string;
  legend: string;
  hint?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
}

/**
 * A `fieldset` with its legend, hint and error. The error summary links to the
 * first control of the group (`firstControlId`).
 */
function ChoiceGroup({
  fieldKey,
  legend,
  hint,
  error,
  children,
}: ChoiceGroupProps) {
  const id = controlId(fieldKey);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <fieldset
      className={styles.group}
      aria-describedby={describedBy}
      aria-invalid={error ? true : undefined}
    >
      <legend className={styles.legend}>{legend}</legend>
      {hint ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
      {children}
    </fieldset>
  );
}

interface Choice {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  note?: string;
}

interface RadioGroupProps {
  fieldKey: string;
  legend: string;
  hint?: string | undefined;
  error?: string | undefined;
  value: string;
  onChange: (value: string) => void;
  choices: readonly Choice[];
}

export function RadioGroup({
  fieldKey,
  legend,
  hint,
  error,
  value,
  onChange,
  choices,
}: RadioGroupProps) {
  return (
    <ChoiceGroup fieldKey={fieldKey} legend={legend} hint={hint} error={error}>
      {choices.map((choice, index) => (
        <label key={choice.value} className={styles.choice}>
          <input
            // The first control carries the id the error summary links to.
            id={index === 0 ? controlId(fieldKey) : undefined}
            type="radio"
            name={fieldKey}
            value={choice.value}
            checked={value === choice.value}
            onChange={() => onChange(choice.value)}
          />
          <span>
            <span className={styles.choiceLabel}>{choice.label}</span>
            {choice.hint ? (
              <span className={styles.choiceHint}>{choice.hint}</span>
            ) : null}
          </span>
        </label>
      ))}
    </ChoiceGroup>
  );
}

interface CheckboxGroupProps {
  fieldKey: string;
  legend: string;
  hint?: string | undefined;
  error?: string | undefined;
  values: readonly string[];
  onChange: (values: string[]) => void;
  choices: readonly Choice[];
}

export function CheckboxGroup({
  fieldKey,
  legend,
  hint,
  error,
  values,
  onChange,
  choices,
}: CheckboxGroupProps) {
  return (
    <ChoiceGroup fieldKey={fieldKey} legend={legend} hint={hint} error={error}>
      {choices.map((choice, index) => (
        <label key={choice.value} className={styles.choice}>
          <input
            id={index === 0 ? controlId(fieldKey) : undefined}
            type="checkbox"
            name={fieldKey}
            value={choice.value}
            checked={values.includes(choice.value)}
            disabled={choice.disabled}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...values, choice.value]
                  : values.filter((v) => v !== choice.value),
              )
            }
          />
          <span>
            <span className={styles.choiceLabel}>{choice.label}</span>
            {choice.note ? (
              <span className={styles.choiceHint}>{choice.note}</span>
            ) : null}
          </span>
        </label>
      ))}
    </ChoiceGroup>
  );
}
