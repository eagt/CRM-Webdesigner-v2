"use client";

import { useId } from "react";
import type { CommentThread } from "@/crm/review/comments";
import { UI } from "./strings";
import styles from "./editor.module.css";

/**
 * The open comments of the review, in the editor (agency only): a heading and
 * a row of numbered buttons. Choosing a number is the host's to act on: it
 * selects the section, marks the words and opens the comment box on the page
 * under them (`CommentCard`). The box is not in this strip.
 */
export function CommentsStrip({
  threads,
  numbers,
  activeId,
  onPick,
}: {
  /** The open comments still to show. */
  threads: readonly CommentThread[];
  numbers: ReadonlyMap<string, number>;
  activeId: string | null;
  onPick: (thread: CommentThread) => void;
}) {
  const ids = useId();
  if (threads.length === 0) return null;
  return (
    <section aria-labelledby={`${ids}-h`} className={styles.commentsStrip}>
      <div className={styles.commentsHead}>
        <h2 id={`${ids}-h`} className={styles.heading}>
          {UI.comments.heading}
        </h2>
        <span className={styles.commentsCount}>
          {UI.comments.open(threads.length)}
        </span>
      </div>
      <ul className={styles.commentsNumbers}>
        {threads.map((thread) => (
          <li key={thread.id}>
            <button
              type="button"
              className={styles.commentNumber}
              aria-pressed={thread.id === activeId}
              onClick={() => onPick(thread)}
            >
              {numbers.get(thread.id)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
