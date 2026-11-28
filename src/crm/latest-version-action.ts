"use server";

import { resolveGenerationActor } from "./generation/actor";
import { latestVersionFor, type LatestOutcome } from "./latest-version";

/**
 * The server action behind the editor's "has the site moved on?" check
 * (P4.10). Organisation comes from the actor seam, never from the request.
 */
export async function latestVersionAction(
  request: unknown,
): Promise<LatestOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return latestVersionFor(actor, request);
}
