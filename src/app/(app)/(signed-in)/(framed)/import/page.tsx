import type { Metadata } from "next";
import { Suspense } from "react";
import { resolveNoCompany } from "@/crm/generation/actor";
import { NoCompanyNotice } from "@/crm/generation/NoCompanyNotice";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import { importSiteAction, readSiteAction } from "@/crm/site-import/actions";
import { ImportScreen } from "@/crm/site-import/ImportScreen";
import { UI } from "@/crm/site-import/strings";

/**
 * Import a site from its address (P7.10): `/import`. For administrators and
 * the team (the actions refuse anyone else); the site goes into the person's
 * project, as a questionnaire site does. Kept out of search engines.
 */
export const metadata: Metadata = {
  title: "Import a site | Webdesigner CRM",
  robots: { index: false, follow: false },
};

/**
 * The time limit of this page's server actions, in seconds: 300 is the most
 * Vercel's Hobby plan allows (Fluid compute, on by default;
 * https://vercel.com/docs/functions/configuring-functions/duration, read
 * 2026-12-03), and Next applies a page's `maxDuration` to its server actions.
 * The import keeps inside it with its own budgets (`src/crm/site-import/run.ts`).
 */
export const maxDuration = 300;

async function Body() {
  const code = await resolveNoCompany();
  return (
    <main id="main" className={styles.page}>
      {code ? (
        <NoCompanyNotice code={code} />
      ) : (
        <>
          <h1 className={styles.title}>{UI.pageTitle}</h1>
          <ImportScreen read={readSiteAction} run={importSiteAction} />
        </>
      )}
    </main>
  );
}

export default function ImportPage() {
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <Body />
    </Suspense>
  );
}
