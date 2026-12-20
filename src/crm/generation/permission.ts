import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { getCompanyAccess } from "../access";

/**
 * Who may start AI writing (P5.10, the brief's "Start AI writing" row): an
 * administrator of the organisation, or a team member assigned to the
 * company. NOT a client (a client sends answers and the team writes: P5.9),
 * and not a team member who is not on the company. The check is on the
 * server, before any limit is read and before anything is called or spent;
 * the screens hide the buttons as a courtesy, this is the wall.
 */
export async function mayStartWriting(
  db: SupabaseClient<Database>,
  input: {
    organisationId: string;
    companyId: string;
    userId: string;
    siteId?: string;
  },
): Promise<boolean> {
  const company = await db
    .from("companies")
    .select("id")
    .eq("id", input.companyId)
    .eq("organisation_id", input.organisationId)
    .is("archived_at", null)
    .maybeSingle();
  if (company.error || !company.data) return false;
  if (input.siteId) {
    const site = await db
      .from("sites")
      .select("id")
      .eq("id", input.siteId)
      .eq("company_id", input.companyId)
      .eq("organisation_id", input.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (site.error || !site.data) return false;
  }
  const access = await getCompanyAccess(db, input).catch(() => null);
  if (!access) return false;
  return access.role === "admin" || (access.role === "team" && access.assigned);
}
