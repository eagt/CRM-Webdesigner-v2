import type { Metadata } from "next";
import { Suspense } from "react";
import authStyles from "@/crm/auth/auth.module.css";
import { listAssignedCompanies } from "@/crm/access";
import { listCompanies } from "@/crm/archive";
import { CompanyManager } from "@/crm/portal/CompanyManager";
import { CompanyList } from "@/crm/portal/CompanyList";
import { listViewableCompanies } from "@/crm/portal/companies";
import { PORTAL } from "@/crm/portal/strings";
import { resolveViewer } from "@/crm/portal/viewer";

/** The companies a person may look at (P6.1): `/companies`. */
export const metadata: Metadata = {
  title: "Companies | Webdesigner CRM",
  robots: { index: false, follow: false },
};

async function Companies() {
  const viewer = await resolveViewer();
  if (!viewer) {
    return (
      <p role="alert" className={authStyles.error}>
        {PORTAL.listEmpty}
      </p>
    );
  }
  const outcome = await listViewableCompanies(viewer);
  if (viewer.role === "client" || !outcome.ok)
    return <CompanyList outcome={outcome} />;
  const archived = await listCompanies(viewer.db, {
    organisationId: viewer.organisationId,
    includeArchived: true,
  }).catch(() => null);
  if (!archived)
    return (
      <p role="alert" className={authStyles.error}>
        {PORTAL.listFailed}
      </p>
    );
  // A team member finds, and may restore, only the deleted companies they are
  // assigned to; an administrator finds all of them.
  const mine =
    viewer.role === "team"
      ? new Set(
          await listAssignedCompanies(viewer.db, {
            organisationId: viewer.organisationId,
            userId: viewer.userId,
          }).catch(() => []),
        )
      : null;
  return (
    <CompanyManager
      companies={outcome.companies}
      deleted={archived.filter(
        (p) => p.archivedAt !== null && (!mine || mine.has(p.id)),
      )}
    />
  );
}

export default function CompaniesPage() {
  return (
    <main id="main" className={`${authStyles.page} ${authStyles.wide}`}>
      <h1 className={authStyles.title}>{PORTAL.listTitle}</h1>
      <p className={authStyles.intro}>{PORTAL.listIntro}</p>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Companies />
      </Suspense>
    </main>
  );
}
