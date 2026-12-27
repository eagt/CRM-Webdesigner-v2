"use client";

import { useId, type ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FIELD, LABEL } from "./editor-ui";

/**
 * The controls the editor's panels share (UI4.7c): a controlled shadcn Select
 * in place of the native ones, the same with its label, and a Checkbox with its
 * label. Each takes and gives plain strings and booleans, as the native
 * controls did, so the panels' handlers did not change.
 */

export interface SelectOption {
  value: string;
  label: string;
}

export interface EditorSelectProps {
  id: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  describedBy?: string;
  invalid?: boolean;
}

/** A controlled shadcn Select. `""` is an ordinary value (the "site's own" choices use it). */
export function EditorSelect({
  id,
  value,
  options,
  onChange,
  disabled,
  describedBy,
  invalid,
}: EditorSelectProps) {
  return (
    <Select
      items={options.map((option) => ({ ...option }))}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === "string" && next !== value) onChange(next);
      }}
    >
      <SelectTrigger
        id={id}
        className="w-full min-w-0"
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A Select with its label above it, and anything under it (a hint). */
export function SelectField({
  label,
  children,
  ...select
}: Omit<EditorSelectProps, "id"> & {
  label: ReactNode;
  /** Under the Select: a hint, a problem. */
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <Field className={FIELD}>
      <FieldLabel htmlFor={id} className={LABEL}>
        {label}
      </FieldLabel>
      <EditorSelect id={id} {...select} />
      {children}
    </Field>
  );
}

/** A Checkbox with its label beside it, at least 36px high. */
export function CheckField({
  label,
  checked,
  onChange,
  disabled,
  describedBy,
  className,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  describedBy?: string;
  /** For a row that must be taller than the default 36px (a 44px touch target). */
  className?: string;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal" className={cn("min-h-9", className)}>
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        aria-describedby={describedBy}
        onCheckedChange={(next) => onChange(next === true)}
      />
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
    </Field>
  );
}
