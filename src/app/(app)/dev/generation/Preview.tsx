"use client";

import { GenerationFlow } from "@/crm/generation/GenerationFlow";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import { UI } from "@/crm/questionnaire/strings";
import { PREVIEW_ANSWERS, PREVIEW_STATES, type PreviewState } from "./states";

/** One state of the generation screen, inside the same page frame as the real one. */
export function Preview({ state }: { state: PreviewState }) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>{UI.title}</h1>
      <GenerationFlow
        answers={PREVIEW_ANSWERS}
        initialState={PREVIEW_STATES[state]}
        // Never answers: a click shows the working state and stays there.
        run={() => new Promise(() => undefined)}
        onEditAnswers={() => undefined}
      />
    </main>
  );
}
