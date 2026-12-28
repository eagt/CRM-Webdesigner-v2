"use server";

import { resolveGenerationActor } from "./generation/actor";
import { reviewNoteFor, type ReviewNoteOutcome } from "./publish-review";

/** The server action behind the publish panel's review note (P11.1). */
export async function publishReviewAction(
  request: unknown,
): Promise<ReviewNoteOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return reviewNoteFor(actor, request);
}
