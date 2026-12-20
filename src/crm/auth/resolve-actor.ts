import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import type { GenerationActor } from "../generation/actor";
import { listAssignedCompanies } from "../access";
import { listCompanies } from "../archive";
import { findDefaultCompany, findMembership } from "./membership";
import { createServiceClient } from "./service-client";
import { getSignedInUser, type SignedInUser } from "./session";

/**
 * The actor for a signed-in person: their organisation (from `memberships`)
 * and its company, with the server's database client. `null` when they belong
 * to no organisation or it has no company, or the database cannot be read:
 * the caller then answers "not signed in", and nothing is written.
 */
export async function actorFor(
  db: SupabaseClient<Database>,
  user: SignedInUser,
): Promise<GenerationActor | null> {
  try {
    const membership = await findMembership(db, user.id);
    if (!membership) return null;
    // A team member writes into the oldest live company they are on (P5.10);
    // an administrator or a client into the organisation's oldest live company.
    const companyId =
      membership.role === "team"
        ? await oldestAssignedCompany(db, membership.organisationId, user.id)
        : await findDefaultCompany(db, membership.organisationId);
    if (!companyId) return null;
    return {
      db,
      organisationId: membership.organisationId,
      companyId,
      authorId: user.id,
    };
  } catch {
    return null;
  }
}

/** Why a signed-in member has no company to write into (X.7). */
export type NoCompany = "no_company" | "no_company_client";

/**
 * Asked only after `actorFor` said `null`, to choose the words. `null` when
 * the reason is anything else (no membership, or the database cannot be read),
 * so those keep the "not signed in" answer. It grants nothing. An
 * administrator and a team member can create a company (X.18); a client asks.
 */
export async function noCompanyFor(
  db: SupabaseClient<Database>,
  user: SignedInUser,
): Promise<NoCompany | null> {
  try {
    const membership = await findMembership(db, user.id);
    if (!membership) return null;
    const companyId =
      membership.role === "team"
        ? await oldestAssignedCompany(db, membership.organisationId, user.id)
        : await findDefaultCompany(db, membership.organisationId);
    if (companyId) return null;
    return membership.role === "client" ? "no_company_client" : "no_company";
  } catch {
    return null;
  }
}

async function oldestAssignedCompany(
  db: SupabaseClient<Database>,
  organisationId: string,
  userId: string,
): Promise<string | null> {
  const assigned = new Set(
    await listAssignedCompanies(db, { organisationId, userId }),
  );
  const live = await listCompanies(db, { organisationId });
  return live.find((company) => assigned.has(company.id))?.id ?? null;
}

/** Who is asking right now: the session's person, or `null`. */
export async function resolveSessionActor(): Promise<GenerationActor | null> {
  const user = await getSignedInUser();
  if (!user) return null;
  const db = createServiceClient();
  if (!db) return null;
  return actorFor(db, user);
}

/** `noCompanyFor` the session's person; `null` when nobody is signed in. */
export async function resolveSessionNoCompany(): Promise<NoCompany | null> {
  const user = await getSignedInUser();
  if (!user) return null;
  const db = createServiceClient();
  if (!db) return null;
  return noCompanyFor(db, user);
}
