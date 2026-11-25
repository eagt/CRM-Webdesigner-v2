import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { tablesWithoutRls } from "../helpers/rls-audit";
import { withPg } from "../helpers/supabase";

// P0.4: RLS baseline. Every table in `public` has RLS on and, until a policy
// is added, denies everything. The first test is the guard that fails when a
// future migration creates or alters a table so that RLS is off.

/** Run `fn` in a transaction that is always rolled back, so no test table survives. */
async function inRolledBackTx<T>(fn: (db: Client) => Promise<T>): Promise<T> {
  return withPg(async (db) => {
    await db.query("begin");
    try {
      return await fn(db);
    } finally {
      await db.query("rollback");
    }
  });
}

describe("RLS baseline", () => {
  it("every table in public has RLS enabled (fails if a migration leaves one off)", async () => {
    const missing = await withPg(tablesWithoutRls);
    expect(
      missing,
      `Tables without RLS: ${missing.join(", ")}. Add ` +
        "`alter table ... enable row level security` and the policies it needs.",
    ).toEqual([]);
  });

  it("the audit itself catches a table with RLS switched off", async () => {
    const missing = await inRolledBackTx(async (db) => {
      await db.query("create table public.p04_audit_probe (id int)");
      await db.query(
        "alter table public.p04_audit_probe disable row level security",
      );
      return tablesWithoutRls(db);
    });
    expect(missing).toEqual(["p04_audit_probe"]);
  });

  describe("tables created without any RLS statement", () => {
    it("CREATE TABLE gets RLS enabled automatically", async () => {
      const missing = await inRolledBackTx(async (db) => {
        await db.query("create table public.p04_plain (id int)");
        return tablesWithoutRls(db);
      });
      expect(missing).toEqual([]);
    });

    it("CREATE TABLE AS and SELECT INTO get RLS enabled automatically", async () => {
      const missing = await inRolledBackTx(async (db) => {
        await db.query("create table public.p04_ctas as select 1 as id");
        await db.query("select 1 as id into public.p04_select_into");
        return tablesWithoutRls(db);
      });
      expect(missing).toEqual([]);
    });

    it("partitioned tables get RLS enabled automatically", async () => {
      const missing = await inRolledBackTx(async (db) => {
        await db.query(
          "create table public.p04_parted (id int) partition by range (id)",
        );
        await db.query(
          "create table public.p04_parted_1 partition of public.p04_parted for values from (0) to (100)",
        );
        return tablesWithoutRls(db);
      });
      expect(missing).toEqual([]);
    });

    it.each(["anon", "authenticated"])(
      "denies %s everything until a policy exists",
      async (role) => {
        await inRolledBackTx(async (db) => {
          await db.query("create table public.p04_deny (id int)");
          await db.query("insert into public.p04_deny values (1)"); // as owner
          await db.query(`set local role ${role}`);

          const read = await db.query("select * from public.p04_deny");
          expect(read.rows).toEqual([]); // row exists, but is invisible

          await expect(
            db.query("insert into public.p04_deny values (2)"),
          ).rejects.toMatchObject({ code: "42501" });
        });
      },
    );

    it("a policy opens exactly what it says, and no more", async () => {
      await inRolledBackTx(async (db) => {
        await db.query("create table public.p04_open (id int)");
        await db.query("insert into public.p04_open values (1)");
        await db.query(
          "create policy read_all on public.p04_open for select to authenticated using (true)",
        );
        await db.query("set local role authenticated");

        const read = await db.query("select * from public.p04_open");
        expect(read.rows).toHaveLength(1);
        await expect(
          db.query("insert into public.p04_open values (2)"),
        ).rejects.toMatchObject({ code: "42501" });
      });
    });
  });

  it("only the event trigger can run rls_auto_enable, not API roles", async () => {
    const { rows } = await withPg((db) =>
      db.query<{ role: string; allowed: boolean }>(`
        select r as role,
               has_function_privilege(r, 'public.rls_auto_enable()', 'execute') as allowed
        from unnest(array['anon', 'authenticated']) as r
      `),
    );
    expect(rows.every((r) => r.allowed === false)).toBe(true);
  });
});
