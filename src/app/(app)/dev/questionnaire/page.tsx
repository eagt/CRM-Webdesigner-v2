import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { generateSiteAction } from "@/crm/generation/actions";
import { QuestionnaireScreen } from "@/crm/questionnaire/QuestionnaireScreen";

/**
 * The questionnaire without the signed-in frame: `/dev/questionnaire`. A
 * development aid like the other `/dev/*` previews (only with
 * `ENABLE_DEV_PREVIEWS=true`, a 404 from `src/proxy.ts` otherwise) for the
 * screenshot and end-to-end tests of the form itself. It is not a way round
 * sign-in: it uses the same server action, which refuses anyone who is not
 * signed in ("You are not signed in"), so nothing can be written from here
 * without a session. The real page is `/questionnaire`.
 */
export const metadata: Metadata = {
  title: "Questionnaire preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export default function QuestionnairePreviewPage() {
  if (!devPreviewsEnabled()) notFound();
  return <QuestionnaireScreen generate={generateSiteAction} />;
}
