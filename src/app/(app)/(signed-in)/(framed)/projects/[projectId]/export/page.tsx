import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listSites } from "@/crm/archive";
import authStyles from "@/crm/auth/auth.module.css";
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
import { projectHref } from "@/crm/portal/links";
import { mayViewProject } from "@/crm/portal/projects";
import { resolveViewer } from "@/crm/portal/viewer";
import { getSite } from "@/crm/site-repository";

/**
 * Export a project's sites (P9.8b): `/projects/<id>/export`. An administrator
 * exports at any time and decides whether the client may; a client exports
 * once the agency has opened it, or asks; a team member sees why not. A
 * project the person may not see answers like one that does not exist.
 * `?failed=<code>` is where the download route sends a person back.
 */
export const metadata: Metadata = {
  title: "Export | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ projectId: "off" }];
}

const first = (value: string | string[] | undefined): string | null =>
  (Array.isArray(value) ? value[0] : value) ?? null;

async function Body({
  params,
  searchParams,
}: Pick<PageProps<"/projects/[projectId]/export">, "params" | "searchParams">) {
  const { projectId } = await params;
  const query = await searchParams;
  const viewer = await resolveViewer();
  const status =
    viewer && (await mayViewProject(viewer, projectId))
      ? await exportStatus(viewer, { projectId })
      : null;
  if (!viewer || !status?.ok) {
    return (
      <>
        <h1 className={authStyles.title}>{EXPORT.title}</h1>
        <p role="alert" className={authStyles.error}>
          {status && !status.ok && status.code === "failed"
            ? EXPORT.failure.failed
            : EXPORT.notFound}
        </p>
      </>
    );
  }
  const listed = status.status.mayExport
    ? await listSites(viewer.db, {
        organisationId: viewer.organisationId,
        projectId,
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
      <h1 className={authStyles.title}>{EXPORT.title}</h1>
      <p className={authStyles.intro}>{EXPORT.intro}</p>
      <p>
        <Link className={authStyles.link} href={projectHref(projectId)}>
          {EXPORT.back}
        </Link>
      </p>
      <ExportPanel
        projectId={projectId}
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
}: PageProps<"/projects/[projectId]/export">) {
  return (
    <main id="main" className={`${authStyles.page} ${authStyles.wide}`}>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Body params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
