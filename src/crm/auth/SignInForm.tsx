"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { signInAction, type FormState } from "./actions";
import { PasswordInput } from "./PasswordInput";
import { authStrings } from "./strings";
import { TurnstileField } from "./TurnstileField";

const INITIAL: FormState = { error: null };

/**
 * Email and password sign-in (P5.1). The server action does the work; `next`
 * is checked there. A refusal is one message for the form, never per field,
 * so it does not say which of the two was wrong.
 */
export function SignInForm({
  next,
  notice,
  captchaSiteKey,
  action = signInAction,
}: {
  next: string;
  /** Something to tell the person before they type, e.g. an invitation that has expired. */
  notice?: string;
  /** The Turnstile site key (P5.11). Without one the form shows no check. */
  captchaSiteKey?: string | null;
  action?: (previous: FormState, data: FormData) => Promise<FormState>;
}) {
  const [state, run, pending] = useActionState(action, INITIAL);
  const t = authStrings.signIn;
  return (
    <form action={run} noValidate>
      <FieldGroup className="gap-5">
        {notice ? <Alert role="status">{notice}</Alert> : null}
        {state.error ? (
          <Alert variant="destructive">{state.error}</Alert>
        ) : null}
        <input type="hidden" name="next" value={next} />
        <Field>
          <FieldLabel htmlFor="sign-in-email">{t.email}</FieldLabel>
          <Input
            id="sign-in-email"
            name="email"
            type="email"
            autoComplete="username"
            required
            defaultValue={state.email ?? ""}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="sign-in-password">{t.password}</FieldLabel>
          <PasswordInput
            id="sign-in-password"
            name="password"
            autoComplete="current-password"
            required
          />
        </Field>
        {captchaSiteKey ? (
          <TurnstileField siteKey={captchaSiteKey} resetSignal={state} />
        ) : null}
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? t.pending : t.submit}
        </Button>
      </FieldGroup>
    </form>
  );
}
