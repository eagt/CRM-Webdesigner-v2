"use server";

import { readAnswersFor, saveAnswersFor } from "./edit-answers";
import type { ReadAnswersOutcome, SaveAnswersOutcome } from "./edit-answers";
import { resolveGenerationActor } from "./generation/actor";

/**
 * The server actions behind the edit-answers screen (P4.11). Who is asking
 * comes from the actor seam (`resolveGenerationActor`, replaced in P5.1),
 * never from the request. Nobody signed in means `signed-out`, nothing read or
 * written. Who may read or save is checked in `edit-answers.ts`.
 */
export async function readAnswersAction(
  request: unknown,
): Promise<ReadAnswersOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return readAnswersFor(actor, request);
}

export async function saveAnswersAction(
  request: unknown,
): Promise<SaveAnswersOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return saveAnswersFor(actor, request);
}
