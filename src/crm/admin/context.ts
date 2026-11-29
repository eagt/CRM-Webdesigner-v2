import { findMembership } from "../auth/membership";
import { createServiceClient } from "../auth/service-client";
import { getSignedInUser } from "../auth/session";
import type { AdminContext } from "./admin";

/**
 * The signed-in administrator as an `AdminContext`, or `null` for everyone
 * else: not signed in, no organisation, or any role but administrator. The
 * organisation comes from `memberships`, never from the request. Every admin
 * screen and every admin server action starts here, so a team member or a
 * client who finds the address or the action gets nothing.
 */
export async function resolveAdminContext(): Promise<AdminContext | null> {
  const user = await getSignedInUser();
  const db = createServiceClient();
  if (!user || !db) return null;
  const membership = await findMembership(db, user.id).catch(() => null);
  if (membership?.role !== "admin") return null;
  return { db, organisationId: membership.organisationId, adminId: user.id };
}
