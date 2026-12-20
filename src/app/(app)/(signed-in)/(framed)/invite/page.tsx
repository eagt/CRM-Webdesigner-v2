import type { Metadata } from "next";
import { Suspense } from "react";
import styles from "@/crm/auth/auth.module.css";
import { AuthPage, INVITE_INTRO } from "@/crm/auth/AuthPage";
import { InviteForm } from "@/crm/auth/InviteForm";
import { listCompanies } from "@/crm/archive";
import { findMembership } from "@/crm/auth/membership";
import { createServiceClient } from "@/crm/auth/service-client";
import { getSignedInUser } from "@/crm/auth/session";

export const metadata: Metadata = {
  title: "Invite a person | Webdesigner CRM",
  robots: { index: false, follow: false },
};

async function InviteScreen() {
  const user = await getSignedInUser();
  const db = createServiceClient();
  const membership =
    user && db ? await findMembership(db, user.id).catch(() => null) : null;
  if (membership?.role !== "admin") {
    return (
      <p role="alert" className={styles.error}>
        Only an administrator can invite people.
      </p>
    );
  }
  const companies = await listCompanies(db!, {
    organisationId: membership.organisationId,
  }).catch(() => []);
  return (
    <InviteForm companies={companies.map(({ id, name }) => ({ id, name }))} />
  );
}

export default function InvitePage() {
  return (
    <AuthPage title="Invite a person" intro={INVITE_INTRO}>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <InviteScreen />
      </Suspense>
    </AuthPage>
  );
}
