import type { Metadata } from "next";
import { Suspense } from "react";
import { resolveNoCompany } from "@/crm/generation/actor";
import { NoCompanyNotice } from "@/crm/generation/NoCompanyNotice";
import { PageFrame } from "@/crm/PageFrame";
import { generateSiteAction } from "@/crm/generation/actions";
import {
  prepareMediaUploadAction,
  verifyMediaUploadsAction,
} from "@/crm/media/actions";
import { QuestionnaireScreen } from "@/crm/questionnaire/QuestionnaireScreen";

export const metadata: Metadata = {
  title: "New site questionnaire | Webdesigner CRM",
};

async function Body() {
  const code = await resolveNoCompany();
  if (code) {
    return (
      <PageFrame width="wide">
        <NoCompanyNotice code={code} />
      </PageFrame>
    );
  }
  return (
    <QuestionnaireScreen
      generate={generateSiteAction}
      prepareUpload={prepareMediaUploadAction.bind(null, null)}
      verifyUpload={verifyMediaUploadsAction.bind(null, null)}
      autoSave
    />
  );
}

export default function QuestionnairePage() {
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <Body />
    </Suspense>
  );
}
