import type { ReactNode } from "react";
import styles from "./auth.module.css";

/**
 * The frame of the sign-in, set-password and invitation screens: the page's
 * `main`, its one `h1` and a line of introduction. One component, so the real
 * routes and the `/dev/auth/<state>` previews the screenshot tests open
 * cannot drift apart.
 */
export function AuthPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.intro}>{intro}</p>
      {children}
    </main>
  );
}

export const SIGN_IN_INTRO =
  "Use the email and password of your account. Accounts are made by an invitation, so there is no sign-up.";
export const SET_PASSWORD_INTRO =
  "You are signed in with your invitation. Choose a password so you can sign in again.";
export const INVITE_INTRO =
  "Make a one-use link for a new team member or client, and send it to them yourself. They open it, choose a password and are in your organisation.";
