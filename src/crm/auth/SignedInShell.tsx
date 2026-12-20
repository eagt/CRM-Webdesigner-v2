import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { signOutAction } from "./actions";
import styles from "./auth.module.css";
import { HeaderHeight } from "./HeaderHeight";
import { findMembership } from "./membership";
import { createServiceClient } from "./service-client";
import { getSignedInUser } from "./session";

/**
 * The frame of every signed-in screen (P5.1): a header with who is signed in,
 * a link to the screens, and Sign out. It is the only place the header is
 * built, so `/dev/*` previews, which have no header, keep their screenshots.
 * It is on every signed-in screen, the editor included, and stays at the top
 * while the page scrolls; `HeaderHeight` tells the page how tall it is
 * (`--crm-header-height`), so other sticky parts sit below it. Like
 * `SignedInGate` it sends anyone who is not signed in to sign-in.
 */
export async function SignedInShell({ children }: { children: ReactNode }) {
  const user = await getSignedInUser();
  if (!user) redirect("/sign-in");
  const db = createServiceClient();
  const membership = db
    ? await findMembership(db, user.id).catch(() => null)
    : null;
  return (
    <>
      <HeaderHeight />
      <header className={styles.header}>
        <nav aria-label="Account" className={styles.nav}>
          <Link href="/account" className={styles.link}>
            Account
          </Link>
          {membership?.role === "client" ? null : (
            <Link href="/companies" className={styles.link}>
              Companies
            </Link>
          )}
          {membership?.role === "admin" ? (
            <>
              <Link href="/admin" className={styles.link}>
                People and access
              </Link>
              <Link href="/admin/ai" className={styles.link}>
                AI service
              </Link>
              <Link href="/invite" className={styles.link}>
                Invite
              </Link>
            </>
          ) : null}
        </nav>
        <div className={styles.who}>
          <span>{user.email ?? "an account without an email"}</span>
          <form action={signOutAction} className={styles.signOut}>
            <button type="submit" className={styles.secondaryButton}>
              Sign Out
            </button>
          </form>
        </div>
      </header>
      {children}
    </>
  );
}
