"use client";

import { PageFrame, PageTitle } from "@/crm/PageFrame";
import { ImportAgainScreen } from "@/crm/site-import/ImportAgainScreen";
import { ImportScreen } from "@/crm/site-import/ImportScreen";
import { UI } from "@/crm/site-import/strings";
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
      <PageFrame width="wide">
        <PageTitle>{UI.again.pageTitle}</PageTitle>
        <ImportAgainScreen
          siteId="6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f"
          baseVersion={3}
          address={AGAIN_ADDRESS}
          backHref="/companies"
          read={never}
          run={never}
          initialState={IMPORT_AGAIN_STATES[state]}
        />
      </PageFrame>
    );
  }
  return (
    <PageFrame width="wide">
      <PageTitle>{UI.pageTitle}</PageTitle>
      <ImportScreen
        read={never}
        run={never}
        initialState={IMPORT_SCREEN_STATES[state]}
      />
    </PageFrame>
  );
}
