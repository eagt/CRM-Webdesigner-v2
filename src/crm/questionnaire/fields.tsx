"use client";

import type { ReactNode } from "react";
import styles from "./questionnaire.module.css";
import { UI } from "./strings";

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
  children: (describedBy: string | undefined) => ReactNode;
}

function FieldShell({
  fieldKey,
  label,
  hint,
  error,
  optional,
  children,
}: FieldShellProps) {
  const id = controlId(fieldKey);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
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
      {error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
      {children(describedBy)}
    </div>
  );
}

interface TextFieldProps {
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
}: TextFieldProps) {
  return (
    <FieldShell
      fieldKey={fieldKey}
      label={label}
      hint={hint}
      error={error}
      optional={optional}
    >
      {(describedBy) => (
        <input
          id={controlId(fieldKey)}
          className={styles.control}
          type={type}
          value={value}
          autoComplete={autoComplete}
          inputMode={inputMode}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FieldShell>
  );
}

interface TextAreaFieldProps {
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
}: TextAreaFieldProps) {
  return (
    <FieldShell
      fieldKey={fieldKey}
      label={label}
      hint={hint}
      error={error}
      optional={optional}
    >
      {(describedBy) => (
        <textarea
          id={controlId(fieldKey)}
          className={styles.control}
          rows={rows}
          value={value}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.value)}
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
