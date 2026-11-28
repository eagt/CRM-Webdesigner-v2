import { Suspense } from "react";
import { SignedInShell } from "@/crm/auth/SignedInShell";

/** The signed-in screens that show the account header: who is signed in, the links, Sign out. */
export default function FramedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <SignedInShell>{children}</SignedInShell>
    </Suspense>
  );
}
