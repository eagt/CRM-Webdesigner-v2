"use client";

import { useState } from "react";
import {
  GenerationFlow,
  type GenerationFlowProps,
} from "@/crm/generation/GenerationFlow";
import type { QuestionnaireAnswers } from "@/spec";
import { answersToDraft } from "./draft";
import { Questionnaire } from "./Questionnaire";
import styles from "./questionnaire.module.css";
import { UI } from "./strings";

/**
 * The page around the questionnaire: the main landmark, the one `h1`, and what
 * is shown once the answers are complete, which is the generation flow (P3.6).
 * The flow's server step is passed in (`generate`, the server action in the
 * app), so this screen imports nothing that runs on the server.
 */
export function QuestionnaireScreen({
  generate,
}: {
  generate: GenerationFlowProps["run"];
}) {
  const [answers, setAnswers] = useState<QuestionnaireAnswers | null>(null);
  const [edited, setEdited] = useState<QuestionnaireAnswers | null>(null);

  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>{UI.title}</h1>
      {answers ? (
        <GenerationFlow
          answers={answers}
          run={generate}
          onEditAnswers={() => {
            setEdited(answers);
            setAnswers(null);
          }}
        />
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
