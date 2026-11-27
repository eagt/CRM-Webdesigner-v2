import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { e2eActor } from "./e2e-actor";

/**
 * Who is asking, and where the site goes (P3.6). Everything a write needs that
 * the browser must never choose: the organisation, the project, the author and
 * the database client.
 */
export interface GenerationActor {
  /** A server-side client (`service_role` until P5.3 adds policies). Never sent to the browser. */
  db: SupabaseClient<Database>;
  organisationId: string;
  /** The project a new site is created in. */
  projectId: string;
  /** An `auth.users` id: the author of every version written. */
  authorId: string;
}

/**
 * THE SEAM FOR AUTH (P5). Returns the signed-in person and their project, or
 * `null` when nobody is signed in or they may not write here.
 *
 * It returns `null` for everyone today (bar the test actor below), on purpose: there is no sign-in yet, so
 * there is nobody the server can trust, and a server action reachable by anyone
 * must not write with a service key on a stranger's say-so. The generation flow
 * is complete and tested without it (the server step takes the actor as an
 * argument), and it answers "not signed in" until P5 replaces this function.
 *
 * NEVER a public, shared or anonymous actor (P3.8). There is no public,
 * no-login questionnaire: the questionnaire is filled in signed in, by the
 * agency, by a client with an account, or by a client the agency invited to
 * that same account (P5.9). The P3.7 limits are per organisation and per site,
 * so a fixed "guest" actor, a demo organisation or a service-key actor for
 * everyone would let one anonymous caller use up the whole organisation's
 * allowance (and spend its AI key). If a person cannot be identified, return
 * `null`. `tests/crm/generation-no-anonymous.test.ts` holds the refusal in
 * place.
 *
 * The one exception is the end-to-end test's actor (P3.9, `e2e-actor.ts`): a
 * fixed identity that exists only with `ENABLE_E2E_ACTOR=true`, outside
 * Vercel, with a database on this machine. It is not a guest: it is switched
 * off in every real environment by three independent checks, and it goes with
 * P5.1.
 *
 * P5.1 replaces this one function with a real session and membership. It must:
 * read the session, find the person's organisation and the project
 * (membership, not a value from the request), create the server client, and
 * return them. Nothing else in the flow changes.
 */
export async function resolveGenerationActor(): Promise<GenerationActor | null> {
  // `null` unless the end-to-end test's switches are all on (P3.9).
  return e2eActor();
}
