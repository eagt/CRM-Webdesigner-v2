"use server";

import { resolveGenerationActor } from "./generation/actor";
import { saveVersionFor, type SaveOutcome } from "./save-version";

/**
 * The server action the editor calls to save a version (P4.7). The
 * organisation and the author come from the actor seam
 * (`resolveGenerationActor`, replaced in P5.1), never from the request, and
 * nobody is signed in unless that seam says so. Returns an outcome, never
 * throws. The role check ("may this person edit?") is P5.
 */
export async function saveVersionAction(
  request: unknown,
): Promise<SaveOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return saveVersionFor(actor, request);
}
