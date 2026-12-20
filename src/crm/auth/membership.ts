import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";

export type Role = "admin" | "team" | "client";

export interface Membership {
  organisationId: string;
  role: Role;
}

/**
 * The organisation a signed-in person belongs to, from `memberships` (never
 * from the request). A person with several memberships gets the oldest one,
 * so the answer is stable; choosing between organisations, and what a role may
 * do, is P5.2. `null` when they belong to none, in which case they can do
 * nothing here.
 */
export async function findMembership(
  db: SupabaseClient<Database>,
  userId: string,
): Promise<Membership | null> {
  const { data, error } = await db
    .from("memberships")
    .select("organisation_id, role")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .order("organisation_id", { ascending: true })
    .limit(1);
  if (error) throw new Error(`memberships read failed: ${error.code}`);
  const row = data?.[0];
  if (!row) return null;
  if (row.role !== "admin" && row.role !== "team" && row.role !== "client") {
    return null;
  }
  return { organisationId: row.organisation_id, role: row.role };
}

/**
 * The company new sites go into: the organisation's oldest live (not archived) one. There is no
 * company picker yet (company assignment is P5.2, the company screens come
 * with the CRM tasks), so this is deliberately simple. `null` when the
 * organisation has no company.
 */
export async function findDefaultCompany(
  db: SupabaseClient<Database>,
  organisationId: string,
): Promise<string | null> {
  const { data, error } = await db
    .from("companies")
    .select("id")
    .eq("organisation_id", organisationId)
    .is("archived_at", null)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(1);
  if (error) throw new Error(`companies read failed: ${error.code}`);
  return data?.[0]?.id ?? null;
}
