import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { secretKey, supabaseEnv } from "./env";

/**
 * The server's own client (`service_role`: it bypasses row-level security
 * until P5.3 adds the policies). Server only. Used after the person has been
 * identified by `getSignedInUser`, and for Auth admin calls (an invitation).
 * `null` when the address or the key is missing.
 */
export function createServiceClient(): SupabaseClient<Database> | null {
  const env = supabaseEnv();
  const key = secretKey();
  if (!env || !key) return null;
  return createClient<Database>(env.url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
