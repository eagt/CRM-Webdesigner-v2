"use client";

import { PageFrame, PageTitle } from "@/crm/PageFrame";
import { StyleConfirm } from "@/crm/site-import/StyleConfirm";
import { UI } from "@/crm/site-import/strings";
import { DEFAULT_TEMPLATE } from "@/spec";
import { IMPORT_PREVIEW_STATES, type ImportPreviewState } from "./states";

/** The confirm step with fixed data, in the same page frame as the questionnaire. */
export function Preview({ state }: { state: ImportPreviewState }) {
  return (
    <PageFrame width="wide">
      <PageTitle>{UI.pageTitle}</PageTitle>
      <StyleConfirm
        site={IMPORT_PREVIEW_STATES[state]}
        template={DEFAULT_TEMPLATE}
        // Nothing to generate here: the import route (P7.10) wires this.
        onAccept={() => undefined}
      />
    </PageFrame>
  );
}
