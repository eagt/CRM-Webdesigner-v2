import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import type { GenerationActor } from "../generation/actor";
import { findDefaultProject, findMembership } from "./membership";
import { createServiceClient } from "./service-client";
import { getSignedInUser, type SignedInUser } from "./session";

/**
 * The actor for a signed-in person: their organisation (from `memberships`)
 * and its project, with the server's database client. `null` when they belong
 * to no organisation or it has no project, or the database cannot be read:
 * the caller then answers "not signed in", and nothing is written.
 */
export async function actorFor(
  db: SupabaseClient<Database>,
  user: SignedInUser,
): Promise<GenerationActor | null> {
  try {
    const membership = await findMembership(db, user.id);
    if (!membership) return null;
    const projectId = await findDefaultProject(db, membership.organisationId);
    if (!projectId) return null;
    return {
      db,
      organisationId: membership.organisationId,
      projectId,
      authorId: user.id,
    };
  } catch {
    return null;
  }
}

/** Who is asking right now: the session's person, or `null`. */
export async function resolveSessionActor(): Promise<GenerationActor | null> {
  const user = await getSignedInUser();
  if (!user) return null;
  const db = createServiceClient();
  if (!db) return null;
  return actorFor(db, user);
}
