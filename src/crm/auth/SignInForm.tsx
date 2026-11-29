"use client";

import { useActionState } from "react";
import { signInAction, type FormState } from "./actions";
import styles from "./auth.module.css";
import { TurnstileField } from "./TurnstileField";

const INITIAL: FormState = { error: null };

/** Email and password sign-in (P5.1). The server action does the work; `next` is checked there. */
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
  return (
    <form action={run} className={styles.form} noValidate>
      {notice ? (
        <p role="status" className={styles.error}>
          {notice}
        </p>
      ) : null}
      {state.error ? (
        <p role="alert" className={styles.error}>
          {state.error}
        </p>
      ) : null}
      <input type="hidden" name="next" value={next} />
      <div className={styles.field}>
        <label htmlFor="sign-in-email" className={styles.label}>
          Email
        </label>
        <input
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="username"
          required
          defaultValue={state.email ?? ""}
          className={styles.control}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor="sign-in-password" className={styles.label}>
          Password
        </label>
        <input
          id="sign-in-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className={styles.control}
        />
      </div>
      {captchaSiteKey ? (
        <TurnstileField siteKey={captchaSiteKey} resetSignal={state} />
      ) : null}
      <button type="submit" disabled={pending} className={styles.primaryButton}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
