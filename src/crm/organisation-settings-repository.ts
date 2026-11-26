// Type-only import: nothing here creates a client. `@supabase/supabase-js` is a
// dev dependency for now (the tests use it); whichever task first creates a
// client in app code (P1.5b or P1.6) adds it as a real dependency.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import {
  OrganisationSettingsError,
  resolveOrganisationSettings,
  type OrganisationSettings,
} from "./organisation-settings";

/**
 * Read one organisation's settings. Falls back to the defaults when the
 * organisation has no settings row (see `resolveOrganisationSettings`), and
 * throws `OrganisationSettingsError` when the organisation does not exist
 * (`not_found`), the query fails (`query_failed`) or the stored data is
 * invalid (`invalid`).
 *
 * The client decides what is allowed: today only a `service_role` client can
 * read the table (no policies until P5.3), so call this from server code.
 */
export async function getOrganisationSettings(
  db: SupabaseClient<Database>,
  organisationId: string,
): Promise<OrganisationSettings> {
  const { data, error } = await db
    .from("organisations")
    .select("id, name, organisation_settings(*)")
    .eq("id", organisationId)
    .maybeSingle();

  if (error) {
    throw new OrganisationSettingsError(
      "query_failed",
      `Could not read the settings of organisation ${organisationId}: ${error.message}`,
      { cause: error },
    );
  }
  if (!data) {
    throw new OrganisationSettingsError(
      "not_found",
      `Organisation ${organisationId} does not exist`,
    );
  }
  return resolveOrganisationSettings(
    { id: data.id, name: data.name },
    data.organisation_settings,
  );
}
