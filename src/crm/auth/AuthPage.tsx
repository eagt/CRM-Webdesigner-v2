import type { ReactNode } from "react";

/**
 * The frame of the sign-in, set-password and invitation screens: the page's
 * `main`, its one `h1` and a line of introduction. One component, so the real
 * routes and the `/dev/auth/<state>` previews the screenshot tests open
 * cannot drift apart. Drawn with the design tokens only (UI4.1).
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
    <main
      id="main"
      className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 pt-10 pb-12"
    >
      <div className="flex flex-col gap-2">
        <h1 className="m-0 font-heading text-2xl leading-tight font-semibold">
          {title}
        </h1>
        <p className="m-0 text-muted-foreground">{intro}</p>
      </div>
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
