import type { Metadata } from "next";
import { generateSiteAction } from "@/crm/generation/actions";
import { prepareMediaUploadAction } from "@/crm/media/actions";
import { QuestionnaireScreen } from "@/crm/questionnaire/QuestionnaireScreen";

export const metadata: Metadata = {
  title: "New site questionnaire | Webdesigner CRM",
};

export default function QuestionnairePage() {
  return (
    <QuestionnaireScreen
      generate={generateSiteAction}
      prepareUpload={prepareMediaUploadAction}
      autoSave
    />
  );
}
