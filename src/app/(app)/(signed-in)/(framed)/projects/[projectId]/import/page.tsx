import { Suspense } from "react";
import { resolveGenerationActor } from "@/crm/generation/actor";
import { actorForCompany } from "@/crm/generation/company-actor";
import {
  readCompanySiteAction,
  importCompanySiteAction,
} from "@/crm/site-import/actions";
import { ImportScreen } from "@/crm/site-import/ImportScreen";
import { UI } from "@/crm/site-import/strings";
import styles from "@/crm/questionnaire/questionnaire.module.css";

export const maxDuration = 300;

async function Body({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const actor = await actorForCompany(
    await resolveGenerationActor(),
    projectId,
  );
  if (!actor) return <p role="alert">This company is not available to you.</p>;
  return (
    <ImportScreen
      read={readCompanySiteAction.bind(null, projectId)}
      run={importCompanySiteAction.bind(null, projectId)}
    />
  );
}

export default function ImportCompanySitePage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>{UI.pageTitle}</h1>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Body params={params} />
      </Suspense>
    </main>
  );
}
