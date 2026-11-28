"use client";

import { useId, useState } from "react";
import styles from "../auth/auth.module.css";

/**
 * A link on this site to show and copy (P5.9): built here from the page's own
 * origin, so the server never has to trust a host header. The person who made
 * it sends it themselves; no email is involved.
 */
export function CopyLink({ label, path }: { label: string; path: string }) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  const link =
    typeof window === "undefined" ? path : `${window.location.origin}${path}`;
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        id={id}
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
  );
}
