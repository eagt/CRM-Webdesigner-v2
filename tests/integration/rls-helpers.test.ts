import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ORG_IDS,
  setupRlsFixture,
  signInAs,
  teardownRlsFixture,
  type PersonaKey,
} from "../helpers/rls";
import { anonClient, serviceClient, withPg } from "../helpers/supabase";

// Sample integration test (P0.2a). It proves the harness: a clean database per
// run, real sign-ins per role, and a second organisation that is walled off.
// The tables here are test-only fixtures, not the real schema.

describe("database state", () => {
  it("starts from a freshly reset database", async () => {
    const { leftovers, users } = await withPg(async (db) => {
      const t = await db.query(
        "select count(*)::int as n from pg_tables where tablename like 'rls_fixture_%'",
      );
      const u = await db.query("select count(*)::int as n from auth.users");
      return { leftovers: t.rows[0].n, users: u.rows[0].n };
    });
    expect(leftovers).toBe(0);
    expect(users).toBe(0); // supabase/seed.sql creates no users
  });
});

describe("RLS helpers (fixture schema)", () => {
  beforeAll(setupRlsFixture);
  afterAll(teardownRlsFixture);

  const titles = (rows: { title: string }[] | null) =>
    (rows ?? []).map((r) => r.title).sort();

  it("anon (not signed in) sees nothing", async () => {
    const { data, error } = await anonClient()
      .from("rls_fixture_items")
      .select("title");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it.each(["admin", "team", "client"] as PersonaKey[])(
    "%s reads own organisation's rows and nothing from the other",
    async (key) => {
      const db = await signInAs(key);
      const { data, error } = await db
        .from("rls_fixture_items")
        .select("title");
      expect(error).toBeNull();
      expect(titles(data)).toEqual(["Org A item"]);
    },
  );

  it.each([
    ["admin", true],
    ["team", true],
    ["client", false],
  ] as [PersonaKey, boolean][])(
    "%s insert allowed = %s",
    async (key, allowed) => {
      const db = await signInAs(key);
      const { error } = await db
        .from("rls_fixture_items")
        .insert({ organisation_id: ORG_IDS.A, title: `by ${key}` });
      if (allowed) expect(error).toBeNull();
      else expect(error?.code).toBe("42501"); // row-level security violation
    },
  );

  it("client cannot delete; admin can", async () => {
    const admin = serviceClient();
    const { data: seeded } = await admin
      .from("rls_fixture_items")
      .insert({ organisation_id: ORG_IDS.A, title: "to delete" })
      .select("id")
      .single();
    const id = seeded?.id as string;

    const clientDelete = await (
      await signInAs("client")
    )
      .from("rls_fixture_items")
      .delete()
      .eq("id", id)
      .select();
    expect(clientDelete.data).toEqual([]); // RLS filters the row out, nothing deleted
    const still = await admin
      .from("rls_fixture_items")
      .select("id")
      .eq("id", id);
    expect(still.data).toHaveLength(1);

    const adminDelete = await (
      await signInAs("admin")
    )
      .from("rls_fixture_items")
      .delete()
      .eq("id", id)
      .select();
    expect(adminDelete.data).toHaveLength(1);
  });

  describe("second organisation (outsider, admin of org B)", () => {
    it("reads only its own organisation", async () => {
      const db = await signInAs("outsider");
      const { data } = await db.from("rls_fixture_items").select("title");
      expect(titles(data)).toEqual(["Org B item"]);
    });

    it("cannot insert into organisation A", async () => {
      const db = await signInAs("outsider");
      const { error } = await db
        .from("rls_fixture_items")
        .insert({ organisation_id: ORG_IDS.A, title: "intruder" });
      expect(error?.code).toBe("42501");
    });

    it("cannot update or delete organisation A rows", async () => {
      const db = await signInAs("outsider");
      const upd = await db
        .from("rls_fixture_items")
        .update({ title: "hijacked" })
        .eq("organisation_id", ORG_IDS.A)
        .select();
      const del = await db
        .from("rls_fixture_items")
        .delete()
        .eq("organisation_id", ORG_IDS.A)
        .select();
      expect(upd.data).toEqual([]);
      expect(del.data).toEqual([]);
      const { data } = await serviceClient()
        .from("rls_fixture_items")
        .select("title")
        .eq("organisation_id", ORG_IDS.A);
      expect(titles(data)).toContain("Org A item");
      expect(titles(data)).not.toContain("hijacked");
    });

    it("cannot see organisation A's memberships or organisation row", async () => {
      const db = await signInAs("outsider");
      const orgs = await db.from("rls_fixture_orgs").select("id");
      const members = await db
        .from("rls_fixture_memberships")
        .select("organisation_id");
      expect(orgs.data?.map((o) => o.id)).toEqual([ORG_IDS.B]);
      expect(members.data?.every((m) => m.organisation_id === ORG_IDS.B)).toBe(
        true,
      );
    });
  });
});
