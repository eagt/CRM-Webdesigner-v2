import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listSites } from "@/crm/archive";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  closeExportAccessAction,
  declineExportAction,
  fulfilExportAction,
  openExportAccessAction,
  requestExportAction,
} from "@/crm/export/actions";
import { exportStatus } from "@/crm/export/export-access";
import { ExportPanel } from "@/crm/export/ExportPanel";
import { EXPORT } from "@/crm/export/strings";
import { PageFrame, PageTitle } from "@/crm/PageFrame";
import { companyHref } from "@/crm/portal/links";
import { mayViewCompany } from "@/crm/portal/companies";
import { resolveViewer } from "@/crm/portal/viewer";
import { getSite } from "@/crm/site-repository";

/**
 * Export a company's sites (P9.8b): `/companies/<id>/export`. An administrator
 * exports at any time and decides whether the client may; a client exports
 * once the agency has opened it, or asks; a team member sees why not. A
 * company the person may not see answers like one that does not exist.
 * `?failed=<code>` is where the download route sends a person back.
 */
export const metadata: Metadata = {
  title: "Export | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ companyId: "off" }];
}

const first = (value: string | string[] | undefined): string | null =>
  (Array.isArray(value) ? value[0] : value) ?? null;

async function Body({
  params,
  searchParams,
}: Pick<
  PageProps<"/companies/[companyId]/export">,
  "params" | "searchParams"
>) {
  const { companyId } = await params;
  const query = await searchParams;
  const viewer = await resolveViewer();
  const status =
    viewer && (await mayViewCompany(viewer, companyId))
      ? await exportStatus(viewer, { companyId })
      : null;
  if (!viewer || !status?.ok) {
    return (
      <>
        <PageTitle>{EXPORT.title}</PageTitle>
        <Alert variant="destructive">
          {status && !status.ok && status.code === "failed"
            ? EXPORT.failure.failed
            : EXPORT.notFound}
        </Alert>
      </>
    );
  }
  const listed = status.status.mayExport
    ? await listSites(viewer.db, {
        organisationId: viewer.organisationId,
        companyId,
      }).catch(() => [])
    : [];
  const sites = await Promise.all(
    listed.map(async (s) => {
      const site = await getSite(viewer.db, {
        organisationId: viewer.organisationId,
        siteId: s.id,
      }).catch(() => null);
      return site ? { id: s.id, name: site.current.spec.meta.name } : null;
    }),
  );
  return (
    <>
      <PageTitle>{EXPORT.title}</PageTitle>
      <p className="m-0 text-muted-foreground">{EXPORT.intro}</p>
      <Button
        variant="outline"
        size="lg"
        className="self-start"
        render={<Link href={companyHref(companyId)} />}
      >
        {EXPORT.back}
      </Button>
      <ExportPanel
        companyId={companyId}
        role={viewer.role}
        sites={sites.filter((s) => s !== null)}
        initialSiteId={first(query.site)}
        status={status.status}
        failed={first(query.failed)}
        actions={{
          open: openExportAccessAction,
          close: closeExportAccessAction,
          request: requestExportAction,
          decline: declineExportAction,
          fulfil: fulfilExportAction,
        }}
      />
    </>
  );
}

export default function ExportPage({
  params,
  searchParams,
}: PageProps<"/companies/[companyId]/export">) {
  return (
    <PageFrame width="wide">
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Body params={params} searchParams={searchParams} />
      </Suspense>
    </PageFrame>
  );
}
