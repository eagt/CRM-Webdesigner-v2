"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  GenerationFlow,
  type GenerationFlowProps,
} from "@/crm/generation/GenerationFlow";
import type { QuestionnaireAnswers } from "@/spec";
import { answersToDraft } from "./draft";
import { logoHostFor, type PrepareUpload } from "./logo-browser";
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
  prepareUpload,
  autoSave = false,
}: {
  generate: GenerationFlowProps["run"];
  /**
   * Save the answers the moment the questionnaire is finished, with no AI
   * (P3.15). The signed-in page turns it on. Off, the `/dev` preview (no
   * sign-in, used by the tests and screenshots) keeps the "ready" panel.
   */
  autoSave?: boolean;
  /** The server step that prepares a logo upload (P3.14); absent: no upload. */
  prepareUpload?: PrepareUpload;
}) {
  const logoHost = useMemo(() => logoHostFor(prepareUpload), [prepareUpload]);
  const router = useRouter();
  const [answers, setAnswers] = useState<QuestionnaireAnswers | null>(null);
  const [edited, setEdited] = useState<QuestionnaireAnswers | null>(null);

  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>{UI.title}</h1>
      {answers ? (
        <GenerationFlow
          answers={answers}
          run={generate}
          autoSave={autoSave}
          onEditAnswers={(site) => {
            // Saved: edit them where they are stored, so no second site is made.
            if (site) {
              router.push(`/sites/${site.siteId}/answers`);
              return;
            }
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
          logoHost={logoHost}
        />
      )}
    </main>
  );
}
