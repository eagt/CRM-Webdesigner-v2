"use client";

import { useState, type ReactNode, type Ref } from "react";
import styles from "./editor.module.css";

export interface FoldPanelProps {
  /** `nav` for the page list; every other panel is a `section`. */
  as?: "section" | "nav";
  headingId: string;
  heading: ReactNode;
  children: ReactNode;
  rootRef?: Ref<HTMLElement>;
  headingRef?: Ref<HTMLHeadingElement>;
  /** -1 when something moves focus to the heading. */
  headingTabIndex?: number;
  /** When this changes, a closed panel opens again (a new section chosen). */
  openKey?: unknown;
  compactHeading?: boolean;
}

/**
 * An editor panel a person can close to its heading with the chevron beside
 * it, to see the other panels, and open again the same way. Closed, the body
 * stays mounted but `hidden`, so half-typed fields keep their text. The
 * chevron has no words of its own: it is named by the heading and says open
 * or closed with `aria-expanded`.
 */
export function FoldPanel({
  as: Tag = "section",
  headingId,
  heading,
  children,
  rootRef,
  headingRef,
  headingTabIndex,
  openKey,
  compactHeading = false,
}: FoldPanelProps) {
  const [open, setOpen] = useState(true);
  const [seenKey, setSeenKey] = useState(openKey);
  if (seenKey !== openKey) {
    setSeenKey(openKey);
    setOpen(true);
  }
  const bodyId = `${headingId}-body`;

  return (
    <Tag
      ref={rootRef as Ref<HTMLElement>}
      aria-labelledby={headingId}
      className={styles.panel}
    >
      <div
        className={`${styles.foldHead} ${compactHeading ? styles.foldHeadCompact : ""}`}
      >
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={headingTabIndex}
          className={styles.heading}
        >
          {heading}
        </h2>
        <button
          type="button"
          className={styles.foldButton}
          aria-labelledby={headingId}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((was) => !was)}
        >
          <svg
            aria-hidden="true"
            focusable="false"
            viewBox="0 0 16 16"
            width="16"
            height="16"
            className={styles.foldChevron}
          >
            <path
              d="M4 6l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      <div id={bodyId} hidden={!open} className={styles.foldBody}>
        {children}
      </div>
    </Tag>
  );
}
