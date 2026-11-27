"use server";

import { resolveGenerationActor } from "../generation/actor";
import { prepareUploads, type PrepareOutcome } from "./uploads";

/**
 * The server action the media picker calls (P4.4): "I want to send these
 * files". The organisation comes from the actor seam (`resolveGenerationActor`,
 * replaced in P5.1), never from the request. Returns an outcome, never throws.
 * `NEXT_PUBLIC_SUPABASE_URL` is read as an object lookup, so Next does not
 * inline it.
 */
export async function prepareMediaUploadAction(
  request: unknown,
): Promise<PrepareOutcome | { ok: false; reason: "signed-out" }> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  const env: Record<string, string | undefined> = process.env;
  const apiUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!apiUrl) return { ok: false, reason: "failed" };
  return prepareUploads(actor, request, apiUrl);
}
