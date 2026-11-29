"use server";

import { redirect } from "next/navigation";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./password-rules";
import { turnstileSiteKey } from "./env";
import { CHECK_FAILED, CHECK_NOT_DONE } from "./turnstile-messages";
import { createInvite, QUESTIONNAIRE_NEXT, type InviteOutcome } from "./invite";
import { safeNext } from "./safe-next";
import { createServiceClient } from "./service-client";
import { createSessionClient, getSignedInUser } from "./session";

/** The state a form action hands back to its form. */
export interface FormState {
  error: string | null;
  /** What the person typed, so a failed attempt does not clear it (never a password). */
  email?: string;
}

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

/**
 * Sign in with email and password (P5.1). One message for a wrong email and a
 * wrong password, so the form does not say which addresses have accounts.
 * Supabase's own rate limit on sign-ins applies on top.
 */
export async function signInAction(
  _previous: FormState,
  data: FormData,
): Promise<FormState> {
  const email = text(data, "email").trim().toLowerCase();
  const password = text(data, "password");
  if (!email || !password) {
    return { error: "Enter your email and your password.", email };
  }
  const client = await createSessionClient();
  if (!client) {
    return { error: "Sign-in is not set up on this server.", email };
  }
  // P5.11: with a Turnstile site key set, the form must bring a token. Supabase
  // Auth verifies it (its CAPTCHA setting holds the secret key), so a missing one
  // is refused here without a call, and a bad one comes back as `captcha_failed`.
  const captchaToken = text(data, "captchaToken");
  if (turnstileSiteKey() && !captchaToken) {
    return { error: CHECK_NOT_DONE, email };
  }
  const { error } = await client.auth.signInWithPassword({
    email,
    password,
    ...(captchaToken ? { options: { captchaToken } } : {}),
  });
  if (error) {
    return {
      error:
        error.code === "captcha_failed"
          ? CHECK_FAILED
          : error.status === 429
            ? "Too many attempts. Wait a few minutes and try again."
            : "The email or the password is not right.",
      email,
    };
  }
  redirect(safeNext(text(data, "next")));
}

/** Sign out here (this browser), then back to the sign-in page. */
export async function signOutAction(): Promise<void> {
  const client = await createSessionClient();
  await client?.auth.signOut({ scope: "local" });
  redirect("/sign-in");
}

/**
 * Set the signed-in person's own password: the last step of accepting an
 * invitation (they arrive with a session from the invitation link), and a way
 * to change it later.
 */
export async function setPasswordAction(
  _previous: FormState,
  data: FormData,
): Promise<FormState> {
  const password = text(data, "password");
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      error: `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return { error: `Use at most ${MAX_PASSWORD_LENGTH} characters.` };
  }
  if (password !== text(data, "confirm")) {
    return { error: "The two passwords are not the same." };
  }
  const user = await getSignedInUser();
  const client = await createSessionClient();
  if (!user || !client) {
    return { error: "Your session ended. Open your invitation link again." };
  }
  const { error } = await client.auth.updateUser({ password });
  if (error) {
    return {
      error:
        error.code === "same_password"
          ? "Choose a password you have not used on this account before."
          : error.code === "weak_password"
            ? "That password is too weak. Make it longer or less guessable."
            : "The password could not be saved. Try again.",
    };
  }
  // A client who came from an invitation to a project goes on to its questionnaire.
  const next = text(data, "next");
  redirect(QUESTIONNAIRE_NEXT.test(next) ? next : "/account?password=saved");
}

/** What the invitation form shows. */
export interface InviteState {
  outcome: InviteOutcome | null;
}

/** An administrator invites a person into their own organisation (`invite.ts`). */
export async function inviteAction(
  _previous: InviteState,
  data: FormData,
): Promise<InviteState> {
  const user = await getSignedInUser();
  const db = createServiceClient();
  if (!db) return { outcome: { ok: false, code: "failed" } };
  return {
    outcome: await createInvite(db, user, {
      email: text(data, "email"),
      role: text(data, "role"),
      projectId: text(data, "projectId"),
    }),
  };
}
