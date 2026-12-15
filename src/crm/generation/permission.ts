import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { getProjectAccess } from "../access";

/**
 * Who may start AI writing (P5.10, the brief's "Start AI writing" row): an
 * administrator of the organisation, or a team member assigned to the
 * project. NOT a client (a client sends answers and the team writes: P5.9),
 * and not a team member who is not on the project. The check is on the
 * server, before any limit is read and before anything is called or spent;
 * the screens hide the buttons as a courtesy, this is the wall.
 */
export async function mayStartWriting(
  db: SupabaseClient<Database>,
  input: {
    organisationId: string;
    projectId: string;
    userId: string;
    siteId?: string;
  },
): Promise<boolean> {
  const project = await db
    .from("projects")
    .select("id")
    .eq("id", input.projectId)
    .eq("organisation_id", input.organisationId)
    .is("archived_at", null)
    .maybeSingle();
  if (project.error || !project.data) return false;
  if (input.siteId) {
    const site = await db
      .from("sites")
      .select("id")
      .eq("id", input.siteId)
      .eq("project_id", input.projectId)
      .eq("organisation_id", input.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (site.error || !site.data) return false;
  }
  const access = await getProjectAccess(db, input).catch(() => null);
  if (!access) return false;
  return access.role === "admin" || (access.role === "team" && access.assigned);
}
