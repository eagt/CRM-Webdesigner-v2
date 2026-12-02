"use client";

import { useActionState } from "react";
import { sendTestEmailAction } from "./actions";
import { IDLE, type AdminFormState } from "./form-state";
import styles from "../auth/auth.module.css";

type Action = (
  previous: AdminFormState,
  data: FormData,
) => Promise<AdminFormState>;

/** The "send test email" button (P6.5b): sends to the administrator's own address. */
export function TestEmailForm({
  action = sendTestEmailAction,
}: {
  action?: Action;
}) {
  const [state, run, pending] = useActionState(action, IDLE);
  return (
    <form action={run} className={styles.form}>
      <p className={styles.hint}>
        Sends a test email to your own address, then sends any queued emails
        that are waiting.
      </p>
      {state.status === "error" ? (
        <p role="alert" className={styles.error}>
          {state.message}
        </p>
      ) : null}
      {state.status === "saved" ? (
        <p role="status" className={styles.success}>
          {state.message}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={styles.primaryButton}>
        {pending ? "Sending…" : "Send Test Email"}
      </button>
    </form>
  );
}
