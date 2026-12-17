import type { Metadata } from "next";
import { Suspense } from "react";
import {
  readAnswersAction,
  saveAnswersAction,
} from "@/crm/edit-answers-action";
import { EditAnswersScreen } from "@/crm/edit-answers/EditAnswersScreen";
import { prepareMediaUploadAction } from "@/crm/media/actions";
import { generateSiteAction } from "@/crm/generation/actions";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import { loadStoredAnswers } from "@/app/(app)/(signed-in)/sites/load";

/**
 * The edit-answers screen on a stored site: `/sites/<site id>/answers` (P4.11;
 * a real, signed-in address since P5.1), like the editor beside it
 * (`../../load.ts`), and kept out of search engines.
 */
export const metadata: Metadata = {
  title: "Edit answers | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ siteId: "off" }];
}

async function StoredAnswers({
  params,
}: {
  params: PageProps<"/sites/[siteId]/answers">["params"];
}) {
  const { siteId } = await params;
  const { answers, version } = await loadStoredAnswers(siteId);
  return (
    <EditAnswersScreen
      siteId={siteId}
      version={version}
      answers={answers}
      host={{ read: readAnswersAction, save: saveAnswersAction }}
      generate={generateSiteAction}
      prepareUpload={prepareMediaUploadAction.bind(null, { siteId })}
    />
  );
}

export default function EditAnswersStoredPage({
  params,
}: PageProps<"/sites/[siteId]/answers">) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>Edit the questionnaire answers</h1>
      <Suspense fallback={<p role="status">Loading the answers…</p>}>
        <StoredAnswers params={params} />
      </Suspense>
    </main>
  );
}
