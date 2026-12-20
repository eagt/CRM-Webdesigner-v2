"use client";

import { useCallback, useEffect, useState } from "react";
import authStyles from "../auth/auth.module.css";
import styles from "./review.module.css";

/** How long a message stays before it closes by itself. */
export const STATUS_SECONDS = 5;

export interface FormMessageState {
  /** `status` is a success (green), `warning` is yellow, `error` is red. */
  kind: "error" | "status" | "warning";
  text: string;
  /** Changes on every new message, so the same text shown twice restarts the timer. */
  id: number;
}

const TONE = { status: "success", warning: "warning", error: "error" } as const;
const TONE_CLASS = {
  status: authStyles.success,
  warning: authStyles.warning,
  error: authStyles.error,
} as const;

/**
 * One message at a time for a screen: `show` opens a message (the same text
 * shown twice restarts the 5 seconds), `close` clears it.
 */
export function useFormMessage() {
  const [message, setMessage] = useState<FormMessageState | null>(null);
  const show = useCallback(
    (kind: FormMessageState["kind"], text: string) =>
      setMessage({ kind, text, id: Date.now() + Math.random() }),
    [],
  );
  const close = useCallback(() => setMessage(null), []);
  return { message, show, close };
}

/**
 * The result line of an action. Every kind closes after 5 seconds and has a
 * close button. Success is green, a warning yellow, an error red.
 */
export function FormMessage({
  message,
  onClose,
}: {
  message: FormMessageState | null;
  onClose: () => void;
}) {
  const id = message?.id;
  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(onClose, STATUS_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [id, onClose]);

  if (!message) return null;
  return (
    <div
      role={message.kind === "error" ? "alert" : "status"}
      data-tone={TONE[message.kind]}
      className={`${TONE_CLASS[message.kind]} ${styles.formMessage}`}
    >
      <span>{message.text}</span>
      <button
        type="button"
        className={styles.formMessageClose}
        aria-label="Close Message"
        onClick={onClose}
      >
        ×
      </button>
    </div>
  );
}
