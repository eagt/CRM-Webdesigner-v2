import type { ReactNode } from "react";
import styles from "./editor.module.css";

/**
 * Closes a part of the editor to someone who may not use it (P5.7). Open, it
 * adds nothing: the children are returned as they are, so the editor looks and
 * behaves exactly as before. Closed, the children sit in a disabled fieldset
 * (every field and button inside is disabled, and skipped by Tab) and the
 * reason is shown as words, not only by greying. It is a courtesy so a person
 * finds out before they try: the server refuses the same changes.
 */
export function Gate({
  open,
  reason,
  children,
}: {
  open: boolean;
  /** Why it is closed, in a sentence. Omit when a page-wide note already says. */
  reason?: string;
  children: ReactNode;
}) {
  if (open) return <>{children}</>;
  return (
    <fieldset disabled className={styles.gate}>
      {reason ? <p className={styles.gateReason}>{reason}</p> : null}
      {children}
    </fieldset>
  );
}
