import type { Metadata } from "next";
import { Suspense } from "react";
import { PageFrame, PageTitle } from "@/crm/PageFrame";
import { resolveNoCompany } from "@/crm/generation/actor";
import { NoCompanyNotice } from "@/crm/generation/NoCompanyNotice";
import { importSiteAction, readSiteAction } from "@/crm/site-import/actions";
import { ImportScreen } from "@/crm/site-import/ImportScreen";
import { UI } from "@/crm/site-import/strings";

/**
 * Import a site from its address (P7.10): `/import`. For administrators and
 * the team (the actions refuse anyone else); the site goes into the person's
 * company, as a questionnaire site does. Kept out of search engines.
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
    <PageFrame width="wide">
      {code ? (
        <NoCompanyNotice code={code} />
      ) : (
        <>
          <PageTitle>{UI.pageTitle}</PageTitle>
          <ImportScreen read={readSiteAction} run={importSiteAction} />
        </>
      )}
    </PageFrame>
  );
}

export default function ImportPage() {
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <Body />
    </Suspense>
  );
}
