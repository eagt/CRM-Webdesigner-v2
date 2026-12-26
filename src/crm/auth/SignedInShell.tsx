import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { signOutAction } from "./actions";
import { findMembership } from "./membership";
import { createServiceClient } from "./service-client";
import { getSignedInUser } from "./session";
import { ShellFrame, type ShellLink } from "./ShellFrame";
import { shellStrings } from "./strings";

/**
 * The frame of the account screens (P5.1, on the Sidebar since UI3.1): the
 * links for the signed-in person's role, who they are, and Sign Out. It is the
 * only place the navigation is built, so `/dev/*` previews keep their
 * screenshots. The editor is not in it; it has its own account bar
 * (`EditorAccountBar`) and keeps its three-column frame. Like `SignedInGate` it sends anyone who is not signed in to
 * sign-in.
 */
export async function SignedInShell({ children }: { children: ReactNode }) {
  const user = await getSignedInUser();
  if (!user) redirect("/sign-in");
  const db = createServiceClient();
  const membership = db
    ? await findMembership(db, user.id).catch(() => null)
    : null;
  const l = shellStrings.links;
  const links: ShellLink[] = [{ href: "/account", label: l.account }];
  if (membership?.role !== "client")
    links.push({ href: "/companies", label: l.companies });
  if (membership?.role === "admin")
    links.push(
      { href: "/admin", label: l.people },
      { href: "/admin/ai", label: l.ai },
      { href: "/invite", label: l.invite },
    );
  return (
    <ShellFrame
      links={links}
      email={user.email ?? shellStrings.noEmail}
      signOut={signOutAction}
    >
      {children}
    </ShellFrame>
  );
}
