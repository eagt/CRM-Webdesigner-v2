import { Suspense } from "react";
import { Alert } from "@/components/ui/alert";
import { PageFrame, PageTitle } from "@/crm/PageFrame";
import { resolveGenerationActor } from "@/crm/generation/actor";
import { actorForCompany } from "@/crm/generation/company-actor";
import {
  readCompanySiteAction,
  importCompanySiteAction,
} from "@/crm/site-import/actions";
import { ImportScreen } from "@/crm/site-import/ImportScreen";
import { UI } from "@/crm/site-import/strings";

export const maxDuration = 300;

async function Body({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params;
  const actor = await actorForCompany(
    await resolveGenerationActor(),
    companyId,
  );
  if (!actor) {
    return (
      <Alert variant="destructive">This company is not available to you.</Alert>
    );
  }
  return (
    <ImportScreen
      read={readCompanySiteAction.bind(null, companyId)}
      run={importCompanySiteAction.bind(null, companyId)}
    />
  );
}

export default function ImportCompanySitePage({
  params,
}: {
  params: Promise<{ companyId: string }>;
}) {
  return (
    <PageFrame width="wide">
      <PageTitle>{UI.pageTitle}</PageTitle>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Body params={params} />
      </Suspense>
    </PageFrame>
  );
}
