"use server";

import { resolveSessionActor } from "./auth/resolve-actor";
import {
  submitClientAnswers,
  type ClientSubmitOutcome,
} from "./client-questionnaire";

/**
 * The server action behind the client's questionnaire (P5.9). Who is asking
 * comes from the session; a visitor who is not signed in gets `not_allowed`
 * and nothing is read or written. Returns an outcome, never throws, and never
 * calls an AI.
 */
export async function submitClientAnswersAction(
  request: unknown,
): Promise<ClientSubmitOutcome> {
  const actor = await resolveSessionActor();
  if (!actor) return { ok: false, code: "not_allowed" };
  const env: Record<string, string | undefined> = process.env;
  return submitClientAnswers(
    {
      db: actor.db,
      organisationId: actor.organisationId,
      authorId: actor.authorId,
      mediaApiUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    },
    request,
  );
}
