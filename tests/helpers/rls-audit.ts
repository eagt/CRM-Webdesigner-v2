import type { Client } from "pg";

/**
 * Names of tables in `public` that do not have row-level security enabled.
 * Covers ordinary and partitioned tables. Partitions are skipped because they
 * are reached through their parent, which carries the policies.
 *
 * Only `public` is checked: it is the schema PostgREST exposes. Supabase's own
 * schemas (auth, storage, ...) are managed by Supabase.
 */
export async function tablesWithoutRls(db: Client): Promise<string[]> {
  const { rows } = await db.query<{ table_name: string }>(`
    select c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relispartition
      and not c.relrowsecurity
    order by c.relname
  `);
  return rows.map((r) => r.table_name);
}
