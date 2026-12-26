import type { Metadata } from "next";
import { Suspense } from "react";
import { Alert } from "@/components/ui/alert";
import { AuthPage, INVITE_INTRO } from "@/crm/auth/AuthPage";
import { InviteForm } from "@/crm/auth/InviteForm";
import { INVITE_PROBLEM } from "@/crm/auth/strings";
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
    return <Alert variant="destructive">{INVITE_PROBLEM.not_allowed}</Alert>;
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
