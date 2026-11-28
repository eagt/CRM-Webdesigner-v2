"use client";

import type { FormState, InviteState } from "./actions";
import type { AuthPreviewState } from "./auth-preview-states";
import { InviteForm } from "./InviteForm";
import { SetPasswordForm } from "./SetPasswordForm";
import { SignInForm } from "./SignInForm";

const refuse =
  (error: string, email?: string) => async (): Promise<FormState> => ({
    error,
    email,
  });

const linkReady = async (): Promise<InviteState> => ({
  outcome: {
    ok: true,
    email: "new.person@example.test",
    role: "client",
    path: "/auth/accept?token_hash=0123456789abcdef0123456789abcdef&type=invite",
  },
});

/**
 * The three forms with fixed answers, for the screenshot tests (P5.1): the
 * action is a fake, so nothing is sent to a server. The screenshots press the
 * button to reach a "refused" or "link ready" state.
 */
export function AuthPreview({ state }: { state: AuthPreviewState }) {
  switch (state) {
    case "sign-in":
      return <SignInForm next="/account" />;
    case "sign-in-refused":
      return (
        <SignInForm
          next="/account"
          action={refuse(
            "The email or the password is not right.",
            "ana@example.test",
          )}
        />
      );
    case "set-password":
      return <SetPasswordForm />;
    case "set-password-refused":
      return <SetPasswordForm action={refuse("Use at least 10 characters.")} />;
    case "invite":
      return <InviteForm />;
    case "invite-link":
      return <InviteForm action={linkReady} />;
  }
}
