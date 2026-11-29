import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage, SIGN_IN_INTRO } from "@/crm/auth/AuthPage";
import { SignInForm } from "@/crm/auth/SignInForm";
import { turnstileSiteKey } from "@/crm/auth/env";
import { safeNext } from "@/crm/auth/safe-next";

export const metadata: Metadata = {
  title: "Sign in | Webdesigner CRM",
  robots: { index: false, follow: false },
};

/** What `?error=` can say. A fixed list: the address bar never supplies text. */
const NOTICES: Record<string, string> = {
  invite:
    "That invitation link did not work. It may have been used already or may have expired. Ask the person who invited you for a new one.",
};

async function SignIn({
  searchParams,
}: Pick<PageProps<"/sign-in">, "searchParams">) {
  const query = await searchParams;
  const one = (value: string | string[] | undefined) =>
    Array.isArray(value) ? value[0] : value;
  const error = one(query.error);
  return (
    <SignInForm
      captchaSiteKey={turnstileSiteKey()}
      next={safeNext(one(query.next))}
      notice={error !== undefined ? NOTICES[error] : undefined}
    />
  );
}

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <AuthPage title="Sign in" intro={SIGN_IN_INTRO}>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <SignIn searchParams={searchParams} />
      </Suspense>
    </AuthPage>
  );
}
