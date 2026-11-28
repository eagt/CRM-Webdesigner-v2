import type { Metadata } from "next";
import { AuthPage, SET_PASSWORD_INTRO } from "@/crm/auth/AuthPage";
import { SetPasswordForm } from "@/crm/auth/SetPasswordForm";

export const metadata: Metadata = {
  title: "Choose a password | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export default function SetPasswordPage() {
  return (
    <AuthPage title="Choose a password" intro={SET_PASSWORD_INTRO}>
      <SetPasswordForm />
    </AuthPage>
  );
}
