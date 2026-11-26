"use client";

import { useState } from "react";
import type { QuestionnaireAnswers } from "@/spec";
import { answersToDraft } from "./draft";
import { Questionnaire } from "./Questionnaire";
import styles from "./questionnaire.module.css";
import { UI } from "./strings";

/**
 * The page around the questionnaire: the main landmark, the one `h1`, and what
 * is shown once the answers are complete. Saving them is P3.2 and starting the
 * generation is P3.6, so for now the screen only says so and lets the person
 * go back and edit.
 */
export function QuestionnaireScreen() {
  const [answers, setAnswers] = useState<QuestionnaireAnswers | null>(null);
  const [edited, setEdited] = useState<QuestionnaireAnswers | null>(null);

  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>{UI.title}</h1>
      {answers ? (
        <section className={styles.done} aria-labelledby="q-done-heading">
          <h2 id="q-done-heading" className={styles.stepHeading}>
            {UI.doneTitle}
          </h2>
          <p>{UI.doneBody}</p>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              setEdited(answers);
              setAnswers(null);
            }}
          >
            {UI.startAgain}
          </button>
        </section>
      ) : (
        <Questionnaire
          // A new key restarts the form from the answers being edited.
          key={edited ? "edit" : "new"}
          {...(edited ? { initialDraft: answersToDraft(edited) } : {})}
          onComplete={setAnswers}
        />
      )}
    </main>
  );
}
