"use client";

import { useState } from "react";
import authStyles from "../auth/auth.module.css";
import type { FeedItem } from "./feed";
import { CardHead } from "./CardHead";
import { REVIEW, ROLE_LABEL } from "./strings";
import styles from "./review.module.css";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What happened on the company, newest first (P6.6). Read only. */
export function FeedPanel({
  items,
  viewerId,
}: {
  items: FeedItem[];
  viewerId: string;
}) {
  const T = REVIEW.feed;
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="feed-h" className={styles.panel}>
      <h2 id="feed-h" className={styles.heading}>
        {T.heading}
      </h2>
      <p className={authStyles.hint}>{T.intro}</p>
      <div>
        <button
          type="button"
          className={authStyles.secondaryButton}
          aria-expanded={open}
          aria-controls="feed-list"
          onClick={() => setOpen((o) => !o)}
        >
          {T.show}
        </button>
      </div>
      {!open ? null : items.length === 0 ? (
        <p className={authStyles.hint}>{T.none}</p>
      ) : (
        <ol id="feed-list" className={styles.threads}>
          {items.map((item) => {
            const role = item.actorRole
              ? ROLE_LABEL[item.actorRole]
              : "Someone";
            const who =
              item.actorId === viewerId ? `${role} (${REVIEW.you})` : role;
            return (
              <li key={item.key} className={styles.thread}>
                <CardHead
                  createdAt={item.createdAt}
                  version={item.version}
                  label={capital(T.kind[item.kind])}
                  who={who}
                />
                {item.text ? <p className={styles.body}>{item.text}</p> : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
