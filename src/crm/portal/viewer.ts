import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { findMembership, type Role } from "../auth/membership";
import { createServiceClient } from "../auth/service-client";
import { getSignedInUser } from "../auth/session";

/**
 * Who is looking at the client portal (P6.1): the signed-in person, their
 * organisation and role, and the server's database client. The organisation
 * and role come from `memberships`, never from the request. Unlike the
 * generation actor it needs no project: a client with no project yet, or a
 * team member with none assigned, still gets a page that says so.
 */
export interface Viewer {
  /** A server-side client. Never sent to the browser. */
  db: SupabaseClient<Database>;
  organisationId: string;
  /** An `auth.users` id. */
  userId: string;
  role: Role;
}

/** The signed-in person as a viewer, or `null` (not signed in, or in no organisation). */
export async function resolveViewer(): Promise<Viewer | null> {
  const user = await getSignedInUser();
  const db = createServiceClient();
  if (!user || !db) return null;
  const membership = await findMembership(db, user.id).catch(() => null);
  if (!membership) return null;
  return {
    db,
    organisationId: membership.organisationId,
    userId: user.id,
    role: membership.role,
  };
}
