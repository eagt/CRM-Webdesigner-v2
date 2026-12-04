import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { projectHref } from "@/crm/portal/links";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import {
  importSiteAgainAction,
  readSiteAgainAction,
} from "@/crm/site-import/actions";
import { ImportAgainScreen } from "@/crm/site-import/ImportAgainScreen";
import { UI } from "@/crm/site-import/strings";
import { readSourceUrl } from "@/spec";
import { loadStoredSite } from "@/app/(app)/(signed-in)/sites/load";

/**
 * Import a URL site again (P7.11): `/sites/<site id>/import-again`. Read for
 * the signed-in person's own organisation (a site elsewhere is a 404); a site
 * with no stored address (made from the questionnaire) is a 404 too. The
 * actions refuse anyone who may not write the site (a client). Kept out of
 * search engines.
 */
export const metadata: Metadata = {
  title: "Import again | Webdesigner CRM",
  robots: { index: false, follow: false },
};

/**
 * 300 s, the most Vercel's Hobby plan allows; Next applies a page's
 * `maxDuration` to its server actions (as `/import`, P7.10).
 */
export const maxDuration = 300;

export function generateStaticParams() {
  return [{ siteId: "off" }];
}

async function ImportAgain({
  params,
}: {
  params: PageProps<"/sites/[siteId]/import-again">["params"];
}) {
  const { siteId } = await params;
  const { spec, version, projectId } = await loadStoredSite(siteId);
  const address = readSourceUrl(spec.source);
  if (!address) notFound();
  return (
    <ImportAgainScreen
      siteId={siteId}
      baseVersion={version}
      address={address}
      backHref={projectHref(projectId)}
      read={readSiteAgainAction}
      run={importSiteAgainAction}
    />
  );
}

export default function ImportAgainPage({
  params,
}: PageProps<"/sites/[siteId]/import-again">) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>{UI.again.pageTitle}</h1>
      <Suspense fallback={<p role="status">Loading the site…</p>}>
        <ImportAgain params={params} />
      </Suspense>
    </main>
  );
}
