"use client";

import { ImportScreen } from "@/crm/site-import/ImportScreen";
import { UI } from "@/crm/site-import/strings";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import { IMPORT_SCREEN_STATES, type ImportScreenPreviewState } from "./states";

/** Never answers: the preview talks to no server. */
const never = () => new Promise<never>(() => undefined);

/** The import screen in one state, in the same page frame as the real page. */
export function Preview({ state }: { state: ImportScreenPreviewState }) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>{UI.pageTitle}</h1>
      <ImportScreen
        read={never}
        run={never}
        initialState={IMPORT_SCREEN_STATES[state]}
      />
    </main>
  );
}
