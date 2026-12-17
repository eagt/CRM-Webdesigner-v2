"use server";

import { resolveGenerationActor } from "../generation/actor";
import { prepareUploads, type PrepareOutcome } from "./uploads";

/**
 * The server action the media picker calls (P4.4): "I want to send these
 * files". The organisation comes from the actor seam (`resolveGenerationActor`,
 * replaced in P5.1), never from the request. `target` says what the files are
 * for (a site, a project, or `null` for the person's own project); it is only
 * a claim, and `prepareUploads` checks the person against it. Returns an outcome, never throws.
 * `NEXT_PUBLIC_SUPABASE_URL` is read as an object lookup, so Next does not
 * inline it.
 */
export async function prepareMediaUploadAction(
  target: unknown,
  request: unknown,
): Promise<PrepareOutcome | { ok: false; reason: "signed-out" }> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  const env: Record<string, string | undefined> = process.env;
  const apiUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!apiUrl) return { ok: false, reason: "failed" };
  return prepareUploads(actor, target, request, apiUrl);
}
