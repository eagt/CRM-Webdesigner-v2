"use client";

import { ImportAgainScreen } from "@/crm/site-import/ImportAgainScreen";
import { ImportScreen } from "@/crm/site-import/ImportScreen";
import { UI } from "@/crm/site-import/strings";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import {
  AGAIN_ADDRESS,
  IMPORT_AGAIN_STATES,
  IMPORT_SCREEN_STATES,
  isImportAgainState,
  type ImportScreenPreviewState,
} from "./states";

/** Never answers: the preview talks to no server. */
const never = () => new Promise<never>(() => undefined);

/** The import screen (or Import Again, P7.11) in one state, in the real page frame. */
export function Preview({ state }: { state: ImportScreenPreviewState }) {
  if (isImportAgainState(state)) {
    return (
      <main id="main" className={styles.page}>
        <h1 className={styles.title}>{UI.again.pageTitle}</h1>
        <ImportAgainScreen
          siteId="6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f"
          baseVersion={3}
          address={AGAIN_ADDRESS}
          backHref="/companies"
          read={never}
          run={never}
          initialState={IMPORT_AGAIN_STATES[state]}
        />
      </main>
    );
  }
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
