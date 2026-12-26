"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { setPasswordAction, type FormState } from "./actions";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password-rules";
import { PasswordInput } from "./PasswordInput";
import { authStrings } from "./strings";

const INITIAL: FormState = { error: null };

/** Choose a password: the last step of accepting an invitation, and "change password" later. */
export function SetPasswordForm({
  next,
  action = setPasswordAction,
  minLength = MIN_PASSWORD_LENGTH,
  maxLength = MAX_PASSWORD_LENGTH,
}: {
  /** Where an invited client goes next (their company's questionnaire), if anywhere. */
  next?: string;
  action?: (previous: FormState, data: FormData) => Promise<FormState>;
  minLength?: number;
  maxLength?: number;
}) {
  const [state, run, pending] = useActionState(action, INITIAL);
  const t = authStrings.setPassword;
  return (
    <form action={run} noValidate>
      <FieldGroup className="gap-5">
        {next ? <input type="hidden" name="next" value={next} /> : null}
        {state.error ? (
          <Alert variant="destructive">{state.error}</Alert>
        ) : null}
        <Field>
          <FieldLabel htmlFor="new-password">{t.password}</FieldLabel>
          <PasswordInput
            id="new-password"
            name="password"
            autoComplete="new-password"
            aria-describedby="new-password-hint"
            required
            minLength={minLength}
            maxLength={maxLength}
          />
          <FieldDescription id="new-password-hint">
            {t.hint(minLength, maxLength)}
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="confirm-password">{t.confirm}</FieldLabel>
          <PasswordInput
            id="confirm-password"
            name="confirm"
            autoComplete="new-password"
            required
          />
        </Field>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? t.pending : t.submit}
        </Button>
      </FieldGroup>
    </form>
  );
}
