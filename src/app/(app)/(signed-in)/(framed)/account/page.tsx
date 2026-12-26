import type { Metadata } from "next";
import { Suspense } from "react";
import { listAssignedCompanies } from "@/crm/access";
import { listCompanies, listSites } from "@/crm/archive";
import { AccountDetails, type AccountView } from "@/crm/auth/AccountDetails";
import { findMembership } from "@/crm/auth/membership";
import { createServiceClient } from "@/crm/auth/service-client";
import { getSignedInUser } from "@/crm/auth/session";
import { accountStrings } from "@/crm/auth/strings";
import { PageFrame } from "@/crm/PageFrame";

export const metadata: Metadata = {
  title: "Account | Webdesigner CRM",
  robots: { index: false, follow: false },
};

async function Details({
  searchParams,
}: Pick<PageProps<"/account">, "searchParams">) {
  const { password } = await searchParams;
  const user = await getSignedInUser();
  const db = createServiceClient();
  const membership =
    user && db ? await findMembership(db, user.id).catch(() => null) : null;
  // A client opens their questionnaire from here (P5.9).
  let companies: AccountView["companies"] = [];
  if (user && db && membership?.role === "client") {
    const assigned: string[] = await listAssignedCompanies(db, {
      organisationId: membership.organisationId,
      userId: user.id,
    }).catch(() => []);
    const live = await listCompanies(db, {
      organisationId: membership.organisationId,
    }).catch(() => []);
    companies = await Promise.all(
      live
        .filter((p) => assigned.includes(p.id))
        .map(async (p) => ({
          id: p.id,
          name: p.name,
          // Sites have no name; the client sees them as Site 1, Site 2, oldest first.
          sites: (
            await listSites(db, {
              organisationId: membership.organisationId,
              companyId: p.id,
            }).catch(() => [])
          ).map((s, i) => ({
            id: s.id,
            label: accountStrings.siteLabel(i + 1),
          })),
        })),
    );
  }
  // A client sees their company's name as the heading (P5.9).
  const title =
    companies.length === 1 ? companies[0].name : accountStrings.title;
  return (
    <AccountDetails
      view={{
        title,
        passwordSaved: password === "saved",
        email: user?.email ?? accountStrings.noEmail,
        roleText: membership
          ? accountStrings.roles[membership.role]
          : accountStrings.noOrganisation,
        companies,
      }}
    />
  );
}

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <PageFrame>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Details searchParams={searchParams} />
      </Suspense>
    </PageFrame>
  );
}
