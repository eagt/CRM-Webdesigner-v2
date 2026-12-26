"use client";

import { useId } from "react";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/**
 * A labelled text control for a server-action form. With `error` it sets
 * `data-invalid` on the Field, `aria-invalid` on the control and
 * `aria-describedby` to the description and the error, so a screen reader
 * hears both. The control is uncontrolled: `defaultValue` carries what the
 * server sent back, because React resets a form after its action runs.
 */
export function FormTextField({
  name,
  label,
  error,
  description,
  defaultValue = "",
  multiline = false,
  ...props
}: {
  name: string;
  label: string;
  error?: string;
  description?: string;
  defaultValue?: string;
  multiline?: boolean;
} & Omit<React.ComponentProps<"input">, "name" | "defaultValue" | "value">) {
  const id = useId();
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;
  const describedBy =
    [description ? descriptionId : null, error ? errorId : null]
      .filter(Boolean)
      .join(" ") || undefined;
  const control = {
    id,
    name,
    defaultValue,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
  } as const;
  return (
    <Field data-invalid={error ? "true" : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {multiline ? (
        <Textarea {...control} />
      ) : (
        <Input {...control} {...props} />
      )}
      {description ? (
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      ) : null}
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </Field>
  );
}
