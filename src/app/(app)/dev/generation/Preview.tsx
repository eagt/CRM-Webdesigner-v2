"use client";

import { PageFrame, PageTitle } from "@/crm/PageFrame";
import { GenerationFlow } from "@/crm/generation/GenerationFlow";
import { UI } from "@/crm/questionnaire/strings";
import { PREVIEW_ANSWERS, PREVIEW_STATES, type PreviewState } from "./states";

/** One state of the generation screen, inside the same page frame as the real one. */
export function Preview({ state }: { state: PreviewState }) {
  return (
    <PageFrame width="wide">
      <PageTitle>{UI.title}</PageTitle>
      <GenerationFlow
        answers={PREVIEW_ANSWERS}
        initialState={PREVIEW_STATES[state]}
        // Never answers: a click shows the working state and stays there.
        run={() => new Promise(() => undefined)}
        onEditAnswers={() => undefined}
      />
    </PageFrame>
  );
}
