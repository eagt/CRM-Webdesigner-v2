import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { generateSiteAction } from "@/crm/generation/actions";
import { ContinueSite } from "@/crm/generation/ContinueSite";
import { siteIsWritten, siteView } from "@/crm/generation/outcome";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import { readQuestionnaireAnswers } from "@/spec";
import { loadStoredSite } from "@/app/(app)/(signed-in)/sites/load";

/**
 * Coming back to a saved site: `/sites/<site id>/continue` (P3.15). A site made
 * from the questionnaire shows what can be done next (write it, edit the
 * answers, open the editor). A site with no saved answers (it came from a
 * URL) has nothing to continue from, so it is a 404 here. Kept out of search
 * engines. Read for the signed-in person's own organisation, like the editor.
 */
export const metadata: Metadata = {
  title: "Continue | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ siteId: "off" }];
}

async function Continue({
  params,
}: {
  params: PageProps<"/sites/[siteId]/continue">["params"];
}) {
  const { siteId } = await params;
  const { spec, version } = await loadStoredSite(siteId);
  const answers = readQuestionnaireAnswers(spec.source);
  if (!answers) notFound();
  return (
    <ContinueSite
      answers={answers}
      site={siteView(siteId, version, spec)}
      written={siteIsWritten(spec)}
      run={generateSiteAction}
    />
  );
}

export default function ContinuePage({
  params,
}: PageProps<"/sites/[siteId]/continue">) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>Continue your site</h1>
      <Suspense fallback={<p role="status">Loading the site…</p>}>
        <Continue params={params} />
      </Suspense>
    </main>
  );
}
