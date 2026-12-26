import { Suspense } from "react";
import { SignedInGate } from "@/crm/auth/SignedInGate";

/**
 * Every screen in this group needs a signed-in person (P5.1). `src/proxy.ts`
 * sends everyone else to the sign-in page before anything renders;
 * `SignedInGate` checks again. The account screens are in `(framed)` (the Sidebar);
 * the editor is in `(editor)` (the account bar on top).
 */
export default function SignedInLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <SignedInGate>{children}</SignedInGate>
    </Suspense>
  );
}
