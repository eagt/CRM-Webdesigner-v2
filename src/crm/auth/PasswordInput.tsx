"use client";

import { useState, type InputHTMLAttributes } from "react";
import styles from "./auth.module.css";

/** A password input with an eye button that shows or hides what was typed. */
export function PasswordInput(
  props: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className">,
) {
  const [shown, setShown] = useState(false);
  return (
    <div className={styles.passwordWrap}>
      <input
        {...props}
        type={shown ? "text" : "password"}
        className={`${styles.control} ${styles.passwordControl}`}
      />
      <button
        type="button"
        className={styles.eyeButton}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        onClick={() => setShown((value) => !value)}
      >
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
          <circle cx="12" cy="12" r="3" />
          {shown ? <path d="M3 3l18 18" /> : null}
        </svg>
      </button>
    </div>
  );
}
