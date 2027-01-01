"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  GenerationFlow,
  type GenerationFlowProps,
} from "@/crm/generation/GenerationFlow";
import { PageFrame, PageTitle } from "@/crm/PageFrame";
import type { QuestionnaireAnswers } from "@/spec";
import { answersToDraft } from "./draft";
import {
  logoHostFor,
  type PrepareUpload,
  type VerifyUpload,
} from "./logo-browser";
import { photoHostFor } from "./photo-browser";
import { Questionnaire } from "./Questionnaire";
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
  verifyUpload,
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
  /** The server step that reads the stored logo back (X.32). */
  verifyUpload?: VerifyUpload;
}) {
  const logoHost = useMemo(
    () => logoHostFor(prepareUpload, verifyUpload),
    [prepareUpload, verifyUpload],
  );
  const photoHost = useMemo(
    () => photoHostFor(prepareUpload, verifyUpload),
    [prepareUpload, verifyUpload],
  );
  const router = useRouter();
  const [answers, setAnswers] = useState<QuestionnaireAnswers | null>(null);
  const [edited, setEdited] = useState<QuestionnaireAnswers | null>(null);

  return (
    <PageFrame width="wide">
      <PageTitle>{UI.title}</PageTitle>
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
          photoHost={photoHost}
        />
      )}
    </PageFrame>
  );
}
