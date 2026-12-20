"use server";

import { resolveAiClient } from "../ai-provider-settings-repository";
import { resolveGenerationActor, resolveNoCompany } from "./actor";
import { actorForCompany } from "./company-actor";
import { runGeneration } from "./run";
import type { GenerationOutcome } from "./types";

/**
 * The server action the generation screen calls (P3.6). It resolves who is
 * asking (the auth seam, `actor.ts`) and which AI service that organisation uses, then runs
 * the step. The request comes from the browser, so it is validated inside
 * `runGeneration`; the organisation, company and author never come from it.
 * Returns an outcome and never throws, so the screen always has something to
 * say.
 */
export async function generateSiteAction(
  request: unknown,
): Promise<GenerationOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) {
    const code = await resolveNoCompany();
    if (code) return { ok: false, code };
  }
  return runGeneration(
    {
      actor,
      // The organisation's own choice of AI service (P3.7a), or the Claude key
      // from the environment. Without an actor nothing is called.
      ai: actor ? await resolveAiClient(actor.db, actor.organisationId) : null,
    },
    request,
  );
}

/** The company in the URL is untrusted and is checked on every request. */
export async function generateCompanySiteAction(
  companyId: string,
  request: unknown,
): Promise<GenerationOutcome> {
  const actor = await actorForCompany(
    await resolveGenerationActor(),
    companyId,
  );
  return runGeneration(
    {
      actor,
      ai: actor ? await resolveAiClient(actor.db, actor.organisationId) : null,
    },
    request,
  );
}
