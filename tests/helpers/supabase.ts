import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { inject } from "vitest";
import type { Database } from "@/types/database.types";

const clientOptions = {
  auth: { persistSession: false, autoRefreshToken: false },
} as const;

/** Connection details for the local stack, supplied by the global setup. */
export function supabaseConfig() {
  return inject("supabase");
}

/** Bypasses RLS. For seeding and for checking what really is in the tables. */
export function serviceClient(): SupabaseClient {
  const { apiUrl, secretKey } = supabaseConfig();
  return createClient(apiUrl, secretKey, clientOptions);
}

/**
 * `serviceClient()` with the generated table and function types, for code that
 * takes a `SupabaseClient<Database>` (the repositories in `src/crm`).
 */
export function serviceDb(): SupabaseClient<Database> {
  const { apiUrl, secretKey } = supabaseConfig();
  return createClient<Database>(apiUrl, secretKey, clientOptions);
}

/** No user signed in: the `anon` role. */
export function anonClient(): SupabaseClient {
  const { apiUrl, publishableKey } = supabaseConfig();
  return createClient(apiUrl, publishableKey, clientOptions);
}

/** Direct superuser Postgres connection, for DDL in test fixtures. */
export async function withPg<T>(fn: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: supabaseConfig().dbUrl });
  await db.connect();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}
