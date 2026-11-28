import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getSignedInUser } from "./session";

/**
 * The second line behind the proxy (P5.1): no signed-in person, no screen (a
 * redirect to sign-in). It draws nothing, so a screen with its own chrome (the
 * editor, whose first Tab stop must be its "Skip to the preview" link) can sit
 * inside it. Screens that want the account header use `SignedInShell`.
 */
export async function SignedInGate({ children }: { children: ReactNode }) {
  if (!(await getSignedInUser())) redirect("/sign-in");
  return <>{children}</>;
}
