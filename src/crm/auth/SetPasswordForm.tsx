"use client";

import { useActionState } from "react";
import { setPasswordAction, type FormState } from "./actions";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password-rules";
import styles from "./auth.module.css";
import { PasswordInput } from "./PasswordInput";

const INITIAL: FormState = { error: null };

/** Choose a password: the last step of accepting an invitation, and "change password" later. */
export function SetPasswordForm({
  next,
  action = setPasswordAction,
  minLength = MIN_PASSWORD_LENGTH,
  maxLength = MAX_PASSWORD_LENGTH,
}: {
  /** Where an invited client goes next (their project's questionnaire), if anywhere. */
  next?: string;
  action?: (previous: FormState, data: FormData) => Promise<FormState>;
  minLength?: number;
  maxLength?: number;
}) {
  const [state, run, pending] = useActionState(action, INITIAL);
  return (
    <form action={run} className={styles.form} noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {state.error ? (
        <p role="alert" className={styles.error}>
          {state.error}
        </p>
      ) : null}
      <div className={styles.field}>
        <label htmlFor="new-password" className={styles.label}>
          New password
        </label>
        <p id="new-password-hint" className={styles.hint}>
          {minLength} to {maxLength} characters. A few random words work well.
        </p>
        <PasswordInput
          id="new-password"
          name="password"
          autoComplete="new-password"
          aria-describedby="new-password-hint"
          required
          minLength={minLength}
          maxLength={maxLength}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor="confirm-password" className={styles.label}>
          Type it again
        </label>
        <PasswordInput
          id="confirm-password"
          name="confirm"
          autoComplete="new-password"
          required
        />
      </div>
      <button type="submit" disabled={pending} className={styles.primaryButton}>
        {pending ? "Saving…" : "Save Password"}
      </button>
    </form>
  );
}
