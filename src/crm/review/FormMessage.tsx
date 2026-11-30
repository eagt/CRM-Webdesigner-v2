"use client";

import { useEffect } from "react";
import authStyles from "../auth/auth.module.css";
import styles from "./review.module.css";

/** How long a success message stays before it closes by itself. */
export const STATUS_SECONDS = 5;

export interface FormMessageState {
  kind: "error" | "status";
  text: string;
  /** Changes on every new message, so the same text shown twice restarts the timer. */
  id: number;
}

/**
 * The result line under a form. A success closes after 5 seconds; an error
 * stays until the person closes it or tries again. Both have a close button.
 */
export function FormMessage({
  message,
  onClose,
}: {
  message: FormMessageState | null;
  onClose: () => void;
}) {
  const id = message?.id;
  const kind = message?.kind;
  useEffect(() => {
    if (id === undefined || kind !== "status") return;
    const timer = setTimeout(onClose, STATUS_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [id, kind, onClose]);

  if (!message) return null;
  return (
    <div
      role={message.kind === "error" ? "alert" : "status"}
      className={`${
        message.kind === "error" ? authStyles.error : authStyles.success
      } ${styles.formMessage}`}
    >
      <span>{message.text}</span>
      <button
        type="button"
        className={styles.formMessageClose}
        aria-label="Close message"
        onClick={onClose}
      >
        ×
      </button>
    </div>
  );
}
