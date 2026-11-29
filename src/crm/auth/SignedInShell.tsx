import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { signOutAction } from "./actions";
import styles from "./auth.module.css";
import { findMembership } from "./membership";
import { createServiceClient } from "./service-client";
import { getSignedInUser } from "./session";

/**
 * The frame of every signed-in screen (P5.1): a header with who is signed in,
 * a link to the screens, and Sign out. It is the only place the header is
 * built, so `/dev/*` previews, which have no header, keep their screenshots,
 * and the editor, which has its own page chrome, stays free of it. Like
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
      <header className={styles.header}>
        <nav aria-label="Account" className={styles.nav}>
          <Link href="/account" className={styles.link}>
            Account
          </Link>
          <Link href="/projects" className={styles.link}>
            Projects
          </Link>
          {/* A client sends answers from their own project (P5.9); writing a site is the team's (P5.10). */}
          {membership?.role === "client" ? null : (
            <Link href="/questionnaire" className={styles.link}>
              New site
            </Link>
          )}
          {membership?.role === "admin" ? (
            <>
              <Link href="/admin" className={styles.link}>
                People and access
              </Link>
              <Link href="/invite" className={styles.link}>
                Invite
              </Link>
            </>
          ) : null}
        </nav>
        <div className={styles.who}>
          <span>
            Signed in as {user.email ?? "an account without an email"}
          </span>
          <form action={signOutAction} className={styles.signOut}>
            <button type="submit" className={styles.secondaryButton}>
              Sign out
            </button>
          </form>
        </div>
      </header>
      {children}
    </>
  );
}
