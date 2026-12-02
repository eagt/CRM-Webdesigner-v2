"use client";

import { useActionState, useId } from "react";
import { changeRoleAction } from "./actions";
import { IDLE, type AdminFormState } from "./form-state";
import { ROLE_OPTIONS } from "./roles";
import styles from "../auth/auth.module.css";

type Action = (
  previous: AdminFormState,
  data: FormData,
) => Promise<AdminFormState>;

/** Change one person's role (P5.6). The server refuses the last administrator. */
export function RoleForm({
  userId,
  role,
  action = changeRoleAction,
}: {
  userId: string;
  role: string;
  action?: Action;
}) {
  const [state, run, pending] = useActionState(action, IDLE);
  const id = useId();
  return (
    <form action={run} className={styles.form}>
      <input type="hidden" name="userId" value={userId} />
      <div className={styles.field}>
        <label htmlFor={`${id}-role`} className={styles.label}>
          Role
        </label>
        <select
          id={`${id}-role`}
          name="role"
          defaultValue={role}
          className={styles.control}
        >
          {ROLE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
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
        {pending ? "Saving…" : "Save Role"}
      </button>
    </form>
  );
}
