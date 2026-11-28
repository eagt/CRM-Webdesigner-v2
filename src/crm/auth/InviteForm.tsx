"use client";

import { useActionState, useState } from "react";
import { inviteAction, type InviteState } from "./actions";
import type { InviteFailure } from "./invite";
import styles from "./auth.module.css";

const INITIAL: InviteState = { outcome: null };

export const INVITE_PROBLEM: Record<InviteFailure, string> = {
  not_signed_in: "You are not signed in. Sign in and try again.",
  not_allowed: "Only an administrator can invite people.",
  invalid: "Enter a valid email address and choose a role.",
  exists: "That email already has an account. Nothing was changed.",
  failed: "The invitation could not be made. Try again.",
};

const ROLES = [
  { value: "team", label: "Team member" },
  { value: "client", label: "Client" },
  { value: "admin", label: "Administrator" },
] as const;

/**
 * Invite a person (P5.1). No email is sent: the result is a one-use link the
 * administrator passes on. The link is built here from the page's own origin,
 * so the server never has to trust a host header.
 */
export function InviteForm({
  action = inviteAction,
}: {
  action?: (previous: InviteState, data: FormData) => Promise<InviteState>;
}) {
  const [state, run, pending] = useActionState(action, INITIAL);
  const [copied, setCopied] = useState(false);
  const outcome = state.outcome;
  const link =
    outcome?.ok && typeof window !== "undefined"
      ? `${window.location.origin}${outcome.path}`
      : outcome?.ok
        ? outcome.path
        : "";
  return (
    <div className={styles.form}>
      <form
        action={run}
        className={styles.form}
        noValidate
        onSubmit={() => setCopied(false)}
      >
        {outcome && !outcome.ok ? (
          <p role="alert" className={styles.error}>
            {INVITE_PROBLEM[outcome.code]}
          </p>
        ) : null}
        <div className={styles.field}>
          <label htmlFor="invite-email" className={styles.label}>
            Email of the person to invite
          </label>
          <input
            id="invite-email"
            name="email"
            type="email"
            autoComplete="off"
            required
            className={styles.control}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="invite-role" className={styles.label}>
            Role
          </label>
          <select
            id="invite-role"
            name="role"
            defaultValue="team"
            className={styles.control}
          >
            {ROLES.map((role) => (
              <option key={role.value} value={role.value}>
                {role.label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={pending}
          className={styles.primaryButton}
        >
          {pending ? "Making the link…" : "Make invitation link"}
        </button>
      </form>
      {outcome?.ok ? (
        <div role="status" className={styles.success}>
          <p>
            <strong>Invitation ready for {outcome.email}.</strong>{" "}
            {outcome.reissued
              ? "They already had an invitation waiting: this link replaces the earlier one, and their role is unchanged. "
              : ""}
            No email was sent. Send them this link yourself. It works once and
            expires in 24 hours. Anyone who has it can use it, so send it only
            to them.
          </p>
          <label htmlFor="invite-link" className={styles.label}>
            Invitation link
          </label>
          <input
            id="invite-link"
            readOnly
            value={link}
            className={styles.inviteLink}
            onFocus={(event) => event.currentTarget.select()}
          />
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              void navigator.clipboard
                .writeText(link)
                .then(() => setCopied(true))
                .catch(() => setCopied(false));
            }}
          >
            {copied ? "Copied" : "Copy the link"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
