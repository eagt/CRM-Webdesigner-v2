"use client";

import { StyleConfirm } from "@/crm/site-import/StyleConfirm";
import { UI } from "@/crm/site-import/strings";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import { DEFAULT_TEMPLATE } from "@/spec";
import { IMPORT_PREVIEW_STATES, type ImportPreviewState } from "./states";

/** The confirm step with fixed data, in the same page frame as the questionnaire. */
export function Preview({ state }: { state: ImportPreviewState }) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>{UI.pageTitle}</h1>
      <StyleConfirm
        site={IMPORT_PREVIEW_STATES[state]}
        template={DEFAULT_TEMPLATE}
        // Nothing to generate here: the import route (P7.10) wires this.
        onAccept={() => undefined}
      />
    </main>
  );
}
