"use server";

import { claudeClientFromEnv } from "@/ai";
import { resolveGenerationActor } from "./actor";
import { runGeneration } from "./run";
import type { GenerationOutcome } from "./types";

/**
 * The server action the generation screen calls (P3.6). It resolves who is
 * asking (the auth seam, `actor.ts`) and whether the AI is set up, then runs
 * the step. The request comes from the browser, so it is validated inside
 * `runGeneration`; the organisation, project and author never come from it.
 * Returns an outcome and never throws, so the screen always has something to
 * say.
 */
export async function generateSiteAction(
  request: unknown,
): Promise<GenerationOutcome> {
  return runGeneration(
    {
      actor: await resolveGenerationActor(),
      ai: claudeClientFromEnv(),
    },
    request,
  );
}
