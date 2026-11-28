import type { Metadata } from "next";
import { Suspense } from "react";
import {
  readAnswersAction,
  saveAnswersAction,
} from "@/crm/edit-answers-action";
import { EditAnswersScreen } from "@/crm/edit-answers/EditAnswersScreen";
import { generateSiteAction } from "@/crm/generation/actions";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import { loadStoredAnswers } from "../../load";

/**
 * The edit-answers screen on a STORED site: `/dev/editor/stored/<site id>/answers`
 * (P4.11), for the end-to-end test. Served only with the previews flag AND the
 * test actor (`src/proxy.ts`, `../../load.ts`), like the editor beside it, and
 * kept out of search engines. P5.1 gives it a real address.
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
  params: PageProps<"/dev/editor/stored/[siteId]/answers">["params"];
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
    />
  );
}

export default function EditAnswersStoredPage({
  params,
}: PageProps<"/dev/editor/stored/[siteId]/answers">) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>Edit the questionnaire answers</h1>
      <Suspense fallback={<p role="status">Loading the answers…</p>}>
        <StoredAnswers params={params} />
      </Suspense>
    </main>
  );
}
