import { REVIEW } from "./strings";
import styles from "./review.module.css";

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * The top of a review card, always in this order:
 * 1. the day and the version ("20 Dec 2026 · Version 4"),
 * 2. what it is and who made it ("Changes asked for: Client (you)").
 * The text of the card goes below it. The day is the UTC day.
 */
export function CardHead({
  createdAt,
  version,
  label,
  who,
}: {
  createdAt: string;
  /** Left out when the card is not about one version. */
  version?: number | null;
  /** What the card is: "Changes asked for", "Comment", "Note". */
  label: string;
  /** Who made it, e.g. "Client (you)". */
  who: string;
}) {
  const date = new Date(createdAt);
  return (
    <>
      <p className={styles.meta}>
        <time dateTime={createdAt}>
          {Number.isNaN(date.getTime()) ? "" : dayFormat.format(date)}
        </time>
        {version != null ? ` · ${REVIEW.versionTitle(version)}` : ""}
      </p>
      <p className={styles.meta}>
        <strong>{label}</strong>: {who}
      </p>
    </>
  );
}
