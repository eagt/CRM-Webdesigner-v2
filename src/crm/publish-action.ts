"use server";

import { resolveGenerationActor } from "./generation/actor";
import {
  publishSiteFor,
  unpublishSiteFor,
  type PublishOutcome,
} from "./publish-site";

/** The server actions behind the publish panel (P11.1). */
export async function publishSiteAction(
  request: unknown,
): Promise<PublishOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return publishSiteFor(actor, request);
}

export async function unpublishSiteAction(
  request: unknown,
): Promise<PublishOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return unpublishSiteFor(actor, request);
}
