import { describe, expect, it } from "vitest";
import { withPg } from "../helpers/supabase";

// X.30: the domain concept "project" is now "company". Nothing in the schema
// may still carry the old word, and the legacy media machinery is gone.

async function names(sql: string, params: unknown[] = []): Promise<string[]> {
  return withPg(async (db) => {
    const { rows } = await db.query<{ n: string }>(sql, params);
    return rows.map((r) => r.n);
  });
}

describe("schema names", () => {
  it("has companies, company_assignments and company_notes, and no projects", async () => {
    const tables = await names(
      "select tablename n from pg_tables where schemaname = 'public'",
    );
    expect(tables).toEqual(
      expect.arrayContaining([
        "companies",
        "company_assignments",
        "company_notes",
      ]),
    );
    expect(tables.filter((t) => /project/i.test(t))).toEqual([]);
  });

  it("has company_id columns and no project_id column", async () => {
    const columns = await names(
      `select table_name || '.' || column_name n
       from information_schema.columns
       where table_schema in ('public', 'private')`,
    );
    expect(columns).toEqual(
      expect.arrayContaining([
        "sites.company_id",
        "company_assignments.company_id",
        "review_events.company_id",
        "review_comments.company_id",
      ]),
    );
    expect(columns.filter((c) => /project/i.test(c))).toEqual([]);
  });

  it("has no index, constraint, trigger, policy or function named after a project", async () => {
    const found = await names(
      `select 'index ' || indexname n from pg_indexes
         where schemaname in ('public', 'private')
       union all select 'constraint ' || conname from pg_constraint
         where connamespace in ('public'::regnamespace, 'private'::regnamespace)
       union all select 'trigger ' || tgname from pg_trigger where not tgisinternal
       union all select 'policy ' || policyname from pg_policies
       union all select 'function ' || p.proname from pg_proc p
         where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)`,
    );
    expect(found.filter((f) => /project/i.test(f))).toEqual([]);
  });

  it("has no function body that still names a project", async () => {
    const bodies = await names(
      `select p.proname n from pg_proc p
       where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
         and p.prokind = 'f'
         and pg_get_functiondef(p.oid) ilike '%project%'`,
    );
    expect(bodies).toEqual([]);
  });

  it("has the company helpers", async () => {
    const fns = await names(
      `select proname n from pg_proc where pronamespace = 'public'::regnamespace`,
    );
    expect(fns).toEqual(
      expect.arrayContaining([
        "can_view_company",
        "media_object_company",
        "erase_company",
      ]),
    );
  });
});

describe("legacy media machinery", () => {
  it("is removed", async () => {
    const legacy = await names(
      `select 'table ' || tablename n from pg_tables where tablename = 'media_legacy_files'
       union all select 'function ' || proname from pg_proc where proname = 'claim_legacy_media'`,
    );
    expect(legacy).toEqual([]);
  });
});
