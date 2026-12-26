import { Suspense } from "react";
import { EditorAccountBar } from "@/crm/auth/EditorAccountBar";

/** The editor: the account bar on top, its own three-column frame below. */
export default function EditorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <EditorAccountBar />
      </Suspense>
      {children}
    </>
  );
}
