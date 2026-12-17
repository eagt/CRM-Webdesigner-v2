import { Suspense } from "react";
import { resolveGenerationActor } from "@/crm/generation/actor";
import { actorForCompany } from "@/crm/generation/company-actor";
import { generateCompanySiteAction } from "@/crm/generation/actions";
import { prepareMediaUploadAction } from "@/crm/media/actions";
import { QuestionnaireScreen } from "@/crm/questionnaire/QuestionnaireScreen";

async function Body({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const actor = await actorForCompany(
    await resolveGenerationActor(),
    projectId,
  );
  if (!actor) return <p role="alert">This company is not available to you.</p>;
  return (
    <QuestionnaireScreen
      generate={generateCompanySiteAction.bind(null, projectId)}
      prepareUpload={prepareMediaUploadAction.bind(null, { projectId })}
      autoSave
    />
  );
}

export default function NewCompanySitePage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <Body params={params} />
    </Suspense>
  );
}
