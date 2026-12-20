import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import {
  resolveSessionActor,
  resolveSessionNoCompany,
  type NoCompany,
} from "../auth/resolve-actor";

/**
 * Who is asking, and where the site goes (P3.6). Everything a write needs that
 * the browser must never choose: the organisation, the company, the author and
 * the database client.
 */
export interface GenerationActor {
  /** A server-side client (`service_role` until P5.3 adds policies). Never sent to the browser. */
  db: SupabaseClient<Database>;
  organisationId: string;
  /** The company a new site is created in. */
  companyId: string;
  /** An `auth.users` id: the author of every version written. */
  authorId: string;
}

/**
 * THE SEAM FOR AUTH (P5.1). Returns the signed-in person with their
 * organisation and company, or `null`.
 *
 * It reads the session (`src/crm/auth/session.ts`: the Auth server checks the
 * token), finds the person's organisation in `memberships` and the
 * organisation's company (`src/crm/auth/resolve-actor.ts`), and pairs them
 * with the server's database client. The organisation, company and author are
 * never taken from the request.
 *
 * It returns `null` for everyone who is not signed in, who belongs to no
 * organisation, or whose organisation has no company yet, and the callers
 * then refuse before they read, call or write anything. NEVER a public, shared
 * or anonymous actor (P3.8): the P3.7 limits are per organisation and per
 * site, so one anonymous caller could use up the whole organisation's allowance
 * (and spend its AI key). `tests/crm/generation-no-anonymous.test.ts` holds
 * the refusal in place.
 *
 * What a role may do is P5.2/P5.3; here a signed-in member is enough.
 */
export async function resolveGenerationActor(): Promise<GenerationActor | null> {
  return resolveSessionActor();
}

/**
 * When `resolveGenerationActor` returned `null`: is it because the signed-in
 * person has no company yet (X.7)? Only chooses the message; grants nothing.
 */
export async function resolveNoCompany(): Promise<NoCompany | null> {
  return resolveSessionNoCompany();
}
