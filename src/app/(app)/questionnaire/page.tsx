import type { Metadata } from "next";
import { QuestionnaireScreen } from "@/crm/questionnaire/QuestionnaireScreen";

export const metadata: Metadata = {
  title: "New site questionnaire | Webdesigner CRM",
};

export default function QuestionnairePage() {
  return <QuestionnaireScreen />;
}
