"use client";

import { useEffect, type RefObject } from "react";
import type { FieldErrors } from "./form-state";

/**
 * After a submit that came back with field errors, moves focus to the first
 * invalid control in the form. `errors` must be a new object for each result
 * (a server action's state is), so a second failed submit focuses again.
 */
export function useFocusFirstError(
  form: RefObject<HTMLFormElement | null>,
  errors: FieldErrors,
) {
  useEffect(() => {
    if (Object.keys(errors).length === 0) return;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [form, errors]);
}
