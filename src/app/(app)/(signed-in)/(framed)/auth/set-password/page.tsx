import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage, SET_PASSWORD_INTRO } from "@/crm/auth/AuthPage";
import { QUESTIONNAIRE_NEXT } from "@/crm/auth/invite";
import { SetPasswordForm } from "@/crm/auth/SetPasswordForm";

export const metadata: Metadata = {
  title: "Choose a password | Webdesigner CRM",
  robots: { index: false, follow: false },
};

async function Form({
  searchParams,
}: Pick<PageProps<"/auth/set-password">, "searchParams">) {
  const { next } = await searchParams;
  // Only the questionnaire path of an invitation is carried (P5.9).
  const carried =
    typeof next === "string" && QUESTIONNAIRE_NEXT.test(next)
      ? next
      : undefined;
  return <SetPasswordForm next={carried} />;
}

export default function SetPasswordPage({
  searchParams,
}: PageProps<"/auth/set-password">) {
  return (
    <AuthPage title="Choose a password" intro={SET_PASSWORD_INTRO}>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Form searchParams={searchParams} />
      </Suspense>
    </AuthPage>
  );
}
