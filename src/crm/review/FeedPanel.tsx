import authStyles from "../auth/auth.module.css";
import type { FeedItem } from "./feed";
import { REVIEW, ROLE_LABEL } from "./strings";
import styles from "./review.module.css";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/** What happened on the project, newest first (P6.6). Read only. */
export function FeedPanel({
  items,
  viewerId,
}: {
  items: FeedItem[];
  viewerId: string;
}) {
  const T = REVIEW.feed;
  return (
    <section aria-labelledby="feed-h" className={styles.panel}>
      <h2 id="feed-h" className={styles.heading}>
        {T.heading}
      </h2>
      <p className={authStyles.hint}>{T.intro}</p>
      {items.length === 0 ? (
        <p className={authStyles.hint}>{T.none}</p>
      ) : (
        <ol className={styles.threads}>
          {items.map((item) => {
            const role = item.actorRole
              ? ROLE_LABEL[item.actorRole]
              : "Someone";
            const who =
              item.actorId === viewerId ? `${role} (${REVIEW.you})` : role;
            return (
              <li key={item.key} className={styles.thread}>
                <p className={styles.meta}>
                  <strong>{who}</strong> {T.kind[item.kind]}
                  {item.version !== null
                    ? ` · ${T.onVersion(item.version)}`
                    : ""}
                  {" · "}
                  <time dateTime={item.createdAt}>
                    {dateFormat.format(new Date(item.createdAt))} UTC
                  </time>
                </p>
                {item.text ? <p className={styles.body}>{item.text}</p> : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
