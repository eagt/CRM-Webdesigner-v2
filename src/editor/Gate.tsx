import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";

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
    <fieldset disabled className="m-0 grid min-w-0 gap-2 border-0 p-0">
      {reason ? <GateNote>{reason}</GateNote> : null}
      {children}
    </fieldset>
  );
}

/** A note that something is closed to this person: advice, not a refusal. */
export function GateNote({ children }: { children: ReactNode }) {
  return (
    <Alert role="note" className="bg-muted py-2 text-foreground">
      {children}
    </Alert>
  );
}
