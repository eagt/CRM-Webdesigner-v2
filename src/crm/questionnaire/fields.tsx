"use client";

import type { ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  RadioGroup as RadioGroupRoot,
  RadioGroupItem,
} from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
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

/** "(optional)" after a label, quieter than the label itself. */
export function OptionalMark() {
  return (
    <span className="font-normal text-muted-foreground"> ({UI.optional})</span>
  );
}

/**
 * The field's message. The error summary above the form is the one live
 * announcement (`role="alert"`), so the message beside the field is text tied
 * to the control with `aria-describedby`, not a second alert.
 */
function FieldMessage({ id, children }: { id: string; children: ReactNode }) {
  return (
    <FieldError id={id} role={undefined}>
      {children}
    </FieldError>
  );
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
    <Field data-invalid={shown ? "true" : undefined}>
      <FieldLabel htmlFor={id}>
        {label}
        {optional ? <OptionalMark /> : null}
      </FieldLabel>
      {hint ? <FieldDescription id={hintId}>{hint}</FieldDescription> : null}
      {shown ? <FieldMessage id={errorId!}>{shown}</FieldMessage> : null}
      {children(describedBy, shown)}
      {limit ? (
        <FieldDescription
          id={countId}
          className={over ? "font-medium text-destructive" : undefined}
        >
          {count}
        </FieldDescription>
      ) : null}
      {limit ? (
        // Screen readers hear the limit, not every keystroke.
        <span className="sr-only" aria-live="polite">
          {reached || over ? count : ""}
        </span>
      ) : null}
    </Field>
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
  inputMode?: "text" | "email" | "tel" | "url" | "numeric";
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
        <Input
          id={controlId(fieldKey)}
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
        <Textarea
          id={controlId(fieldKey)}
          // The text box grows with its text (`field-sizing`); rows set the least.
          rows={rows}
          className="resize-y"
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

/**
 * A choice from a list: the shadcn Select, controlled, so what is shown and
 * what the answers hold stay together. The questionnaire keeps its answers in
 * state (nothing is posted from here), so the Select has no `name`.
 */
export function SelectField({
  fieldKey,
  label,
  hint,
  error,
  value,
  onChange,
  options,
}: SelectFieldProps) {
  const items = options.map((option) => ({ ...option }));
  return (
    <FieldShell fieldKey={fieldKey} label={label} hint={hint} error={error}>
      {(describedBy) => (
        <Select
          items={items}
          value={value}
          onValueChange={(next) => onChange(String(next ?? value))}
        >
          <SelectTrigger
            id={controlId(fieldKey)}
            className="w-full"
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
 * first control of the group (`controlId(fieldKey)`). Also used for text fields
 * that belong together, where each field shows its own error.
 */
export function ChoiceGroup({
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
    <FieldSet
      className="gap-3"
      aria-describedby={describedBy}
      data-invalid={error ? "true" : undefined}
    >
      <FieldLegend variant="label" className="mb-0">
        {legend}
      </FieldLegend>
      {hint ? <FieldDescription id={hintId}>{hint}</FieldDescription> : null}
      {error ? <FieldMessage id={errorId!}>{error}</FieldMessage> : null}
      {children}
    </FieldSet>
  );
}

interface Choice {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  note?: string;
  /** Shown right under a ticked checkbox (P3.24: the link a goal needs). */
  below?: ReactNode;
}

/** The id of one choice: the first carries the id the error summary links to. */
const choiceId = (fieldKey: string, value: string, index: number) =>
  index === 0 ? controlId(fieldKey) : `${controlId(fieldKey)}-${value}`;

/** A choice's label and its hint, beside the box or dot. */
function ChoiceText({
  id,
  label,
  hint,
}: {
  id: string;
  label: string;
  hint: string | undefined;
}) {
  return (
    <FieldContent>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {hint ? (
        <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
      ) : null}
    </FieldContent>
  );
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

/** One choice of several: the shadcn Radio Group inside a fieldset. */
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
      <RadioGroupRoot
        value={value}
        onValueChange={(next) => onChange(String(next))}
      >
        {choices.map((choice, index) => {
          const id = choiceId(fieldKey, choice.value, index);
          return (
            <Field key={choice.value} orientation="horizontal">
              <RadioGroupItem
                id={id}
                value={choice.value}
                aria-describedby={choice.hint ? `${id}-hint` : undefined}
              />
              <ChoiceText id={id} label={choice.label} hint={choice.hint} />
            </Field>
          );
        })}
      </RadioGroupRoot>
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

/** Several choices: one shadcn Checkbox each, inside a fieldset. */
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
      <div data-slot="checkbox-group" className="flex flex-col gap-3">
        {choices.map((choice, index) => {
          const id = choiceId(fieldKey, choice.value, index);
          const text = choice.note ?? choice.hint;
          const checked = values.includes(choice.value);
          return (
            <div key={choice.value} className="flex flex-col gap-3">
              <Field orientation="horizontal">
                <Checkbox
                  id={id}
                  checked={checked}
                  disabled={choice.disabled}
                  aria-describedby={text ? `${id}-hint` : undefined}
                  onCheckedChange={(checked) =>
                    onChange(
                      checked
                        ? [...values, choice.value]
                        : values.filter((v) => v !== choice.value),
                    )
                  }
                />
                <ChoiceText id={id} label={choice.label} hint={text} />
              </Field>
              {checked && choice.below ? (
                <div className="pl-7">{choice.below}</div>
              ) : null}
            </div>
          );
        })}
      </div>
    </ChoiceGroup>
  );
}

interface ConfirmBoxProps {
  fieldKey: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** One box the person ticks to confirm something (P3.25a: the customers agreed to be quoted). */
export function ConfirmBox({
  fieldKey,
  label,
  hint,
  error,
  checked,
  onChange,
}: ConfirmBoxProps) {
  const id = controlId(fieldKey);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-2">
      <Field orientation="horizontal" data-invalid={error ? "true" : undefined}>
        <Checkbox
          id={id}
          checked={checked}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onCheckedChange={(value) => onChange(value === true)}
        />
        <FieldContent>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          {hint ? (
            <FieldDescription id={hintId}>{hint}</FieldDescription>
          ) : null}
        </FieldContent>
      </Field>
      {error ? <FieldMessage id={errorId!}>{error}</FieldMessage> : null}
    </div>
  );
}
