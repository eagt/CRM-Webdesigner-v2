"use client";

import { useRouter } from "next/navigation";
import type { QuestionnaireAnswers } from "@/spec";
import { GenerationFlow, type GenerationFlowProps } from "./GenerationFlow";
import type { SiteView } from "./types";

/**
 * Coming back to a saved site (P3.15), from the project page. A site that has
 * only its saved answers shows the same panel as right after saving: Write My
 * Site, Edit Answers and the editor. A written site shows the latest version,
 * with its sections to write again. "Edit Answers" goes to the saved answers
 * (the edit-answers screen), so nothing is saved twice.
 */
export function ContinueSite({
  answers,
  site,
  written,
  run,
}: {
  answers: QuestionnaireAnswers;
  site: SiteView;
  written: boolean;
  run: GenerationFlowProps["run"];
}) {
  const router = useRouter();
  return (
    <GenerationFlow
      answers={answers}
      run={run}
      onEditAnswers={(target) =>
        router.push(`/sites/${(target ?? site).siteId}/answers`)
      }
      initialState={
        written
          ? { phase: "done", site, warnings: [] }
          : { phase: "done", did: "save", site, warnings: [] }
      }
    />
  );
}
