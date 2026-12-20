import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SiteFixtures } from "../helpers/site-fixtures";
import {
  anonClient,
  serviceClient,
  supabaseConfig,
  withPg,
} from "../helpers/supabase";

// P5.3: the policies for a signed-in person, with real sign-ins (PostgREST and
// a user's JWT), for every role, a team member who is not assigned, and a
// second organisation. P5.8 grows this into one test per row of the brief's
// permissions table; this file proves what P5.3 grants and what it refuses.

const fixtures = new SiteFixtures();
const admin = serviceClient();
const spec = { schemaVersion: 1, meta: { version: 1 } };

type Key = "admin" | "team" | "team2" | "client" | "outsider";
const ids = {} as Record<Key, string>;
const dbs = {} as Record<Key, SupabaseClient>;
const PASSWORD = "policy-test-password-1";

let orgA: string;
let orgB: string;
let companyA1: string; // team and client assigned
let companyA2: string; // nobody but the admin
let companyB: string;
let siteA1: string;
let siteA2: string;
let siteB: string;
let usageA: string;

async function signedIn(email: string): Promise<SupabaseClient> {
  const { apiUrl, publishableKey } = supabaseConfig();
  const client = createClient(apiUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({
    email,
    password: PASSWORD,
  });
  if (error) throw new Error(`sign-in failed: ${error.message}`);
  return client;
}

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  for (const key of ["admin", "team", "team2", "client", "outsider"] as Key[]) {
    const email = `p53-${key}-${run}@example.test`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    });
    if (error) throw error;
    ids[key] = data.user.id;
    dbs[key] = await signedIn(email);
  }
  orgA = await fixtures.organisation();
  orgB = await fixtures.organisation();
  await fixtures.member(orgA, ids.admin, "admin");
  await fixtures.member(orgA, ids.team, "team");
  await fixtures.member(orgA, ids.team2, "team");
  await fixtures.member(orgA, ids.client, "client");
  await fixtures.member(orgB, ids.outsider, "admin");
  companyA1 = await fixtures.company(orgA);
  companyA2 = await fixtures.company(orgA);
  companyB = await fixtures.company(orgB);
  const site = (organisationId: string, companyId: string) =>
    fixtures.rawSite({
      organisationId,
      companyId,
      authorId: ids.admin,
      versions: [{ version: 1, spec }],
    });
  siteA1 = await site(orgA, companyA1);
  siteA2 = await site(orgA, companyA2);
  siteB = await site(orgB, companyB);
  await fixtures.limits(orgA, {});
  await fixtures.limits(orgB, {});
  await withPg(async (pg) => {
    await pg.query(
      `insert into public.company_assignments (organisation_id, company_id, user_id)
       values ($1, $2, $3), ($1, $2, $4)`,
      [orgA, companyA1, ids.team, ids.client],
    );
    const r = await pg.query(
      `insert into public.ai_usage (organisation_id, company_id, site_id, author_id, kind, reserved_tokens)
       values ($1, $2, $3, $4, 'all', 10) returning id`,
      [orgA, companyA1, siteA1, ids.admin],
    );
    usageA = r.rows[0].id;
  });
});

// Companies made through the API in this file, removed before the fixtures.
const madeCompanies: string[] = [];

afterAll(async () => {
  if (madeCompanies.length) {
    await withPg((pg) =>
      pg.query("delete from public.companies where id = any($1::uuid[])", [
        madeCompanies,
      ]),
    );
  }
  await fixtures.cleanup();
  for (const id of Object.values(ids)) await admin.auth.admin.deleteUser(id);
});

const idsOf = (rows: { id: string }[] | null) => (rows ?? []).map((r) => r.id);
const sorted = (a: string[]) => [...a].sort();

describe("nobody signed in", () => {
  it("reads and writes nothing, on every table", async () => {
    const anon = anonClient();
    for (const table of [
      "organisations",
      "memberships",
      "companies",
      "sites",
      "site_versions",
      "organisation_settings",
      "ai_usage",
      "company_assignments",
      "capability_grants",
      "section_grants",
      "ai_provider_settings",
    ]) {
      const read = await anon.from(table).select("*").limit(1);
      expect(read.error?.code, table).toBe("42501");
    }
    const write = await anon
      .from("companies")
      .insert({ organisation_id: orgA, name: "x" });
    expect(write.error?.code).toBe("42501");
  });
});

describe("what each person can read", () => {
  it("the organisation: members only", async () => {
    for (const key of ["admin", "team", "team2", "client"] as Key[]) {
      const { data } = await dbs[key].from("organisations").select("id");
      expect(idsOf(data), key).toEqual([orgA]);
    }
    const { data } = await dbs.outsider.from("organisations").select("id");
    expect(idsOf(data)).toEqual([orgB]);
  });

  it("companies: an admin all of theirs, team and client only the assigned, nothing of another organisation", async () => {
    const seen = async (key: Key) =>
      sorted(idsOf((await dbs[key].from("companies").select("id")).data));
    expect(await seen("admin")).toEqual(sorted([companyA1, companyA2]));
    expect(await seen("team")).toEqual([companyA1]);
    expect(await seen("client")).toEqual([companyA1]);
    expect(await seen("team2")).toEqual([]);
    expect(await seen("outsider")).toEqual([companyB]);
  });

  it("sites and versions follow the company", async () => {
    const sites = async (key: Key) =>
      sorted(idsOf((await dbs[key].from("sites").select("id")).data));
    expect(await sites("admin")).toEqual(sorted([siteA1, siteA2]));
    expect(await sites("team")).toEqual([siteA1]);
    expect(await sites("client")).toEqual([siteA1]);
    expect(await sites("team2")).toEqual([]);
    expect(await sites("outsider")).toEqual([siteB]);
    const versions = async (key: Key) =>
      sorted(
        (
          (await dbs[key].from("site_versions").select("site_id")).data ?? []
        ).map((r) => r.site_id),
      );
    expect(await versions("admin")).toEqual(sorted([siteA1, siteA2]));
    expect(await versions("client")).toEqual([siteA1]);
    expect(await versions("team2")).toEqual([]);
    expect(await versions("outsider")).toEqual([siteB]);
  });

  it("memberships: your own row, and an admin sees the organisation's", async () => {
    const users = async (key: Key) =>
      sorted(
        ((await dbs[key].from("memberships").select("user_id")).data ?? []).map(
          (r) => r.user_id,
        ),
      );
    expect(await users("admin")).toEqual(
      sorted([ids.admin, ids.team, ids.team2, ids.client]),
    );
    expect(await users("team")).toEqual([ids.team]);
    expect(await users("client")).toEqual([ids.client]);
    expect(await users("outsider")).toEqual([ids.outsider]);
  });

  it("settings and the usage log: admin only", async () => {
    const settings = (key: Key) =>
      dbs[key].from("organisation_settings").select("organisation_id");
    expect(
      ((await settings("admin")).data ?? []).map((r) => r.organisation_id),
    ).toEqual([orgA]);
    for (const key of ["team", "client", "team2"] as Key[]) {
      expect((await settings(key)).data, key).toEqual([]);
      expect((await dbs[key].from("ai_usage").select("id")).data, key).toEqual(
        [],
      );
    }
    expect(idsOf((await dbs.admin.from("ai_usage").select("id")).data)).toEqual(
      [usageA],
    );
    // Another organisation's admin sees none of it.
    expect((await dbs.outsider.from("ai_usage").select("id")).data).toEqual([]);
  });

  it("access rows: your own, and an admin sees the organisation's", async () => {
    const mine = async (key: Key) =>
      sorted(
        (
          (await dbs[key].from("company_assignments").select("user_id")).data ??
          []
        ).map((r) => r.user_id),
      );
    expect(await mine("admin")).toEqual(sorted([ids.team, ids.client]));
    expect(await mine("team")).toEqual([ids.team]);
    expect(await mine("client")).toEqual([ids.client]);
    expect(await mine("team2")).toEqual([]);
    expect(await mine("outsider")).toEqual([]);
  });

  it("the AI provider settings are closed to every signed-in person, an admin included", async () => {
    for (const key of ["admin", "team", "client", "outsider"] as Key[]) {
      const { error } = await dbs[key].from("ai_provider_settings").select("*");
      expect(error?.code, key).toBe("42501");
    }
  });
});

describe("what a person can write", () => {
  it("only an admin makes or renames a company, in their own organisation", async () => {
    const made = await dbs.admin
      .from("companies")
      .insert({ organisation_id: orgA, name: "Made by the admin" })
      .select("id")
      .single();
    expect(made.error).toBeNull();
    madeCompanies.push(made.data!.id);
    for (const key of ["team", "client", "team2"] as Key[]) {
      const r = await dbs[key]
        .from("companies")
        .insert({ organisation_id: orgA, name: "no" });
      expect(r.error?.code, key).toBe("42501");
    }
    // The other organisation's admin cannot make one in this organisation.
    const cross = await dbs.outsider
      .from("companies")
      .insert({ organisation_id: orgA, name: "no" });
    expect(cross.error?.code).toBe("42501");

    const renamed = await dbs.admin
      .from("companies")
      .update({ name: "Renamed" })
      .eq("id", companyA1)
      .select("id");
    expect(renamed.data).toHaveLength(1);
    for (const key of ["team", "client", "outsider"] as Key[]) {
      const r = await dbs[key]
        .from("companies")
        .update({ name: "Hacked" })
        .eq("id", companyA1)
        .select("id");
      expect(r.data ?? [], key).toEqual([]);
    }
    const { rows } = await withPg((pg) =>
      pg.query("select name from public.companies where id = $1", [companyA1]),
    );
    expect(rows[0].name).toBe("Renamed");
  });

  it("a person's session can change nothing but a company's name", async () => {
    // The organisation of a company cannot be moved (no column privilege).
    const r = await dbs.admin
      .from("companies")
      .update({ organisation_id: orgB })
      .eq("id", companyA1);
    expect(r.error?.code).toBe("42501");
  });

  it("nobody writes sites or versions with their own session (a save goes through the server until P5.4 and P5.5)", async () => {
    for (const key of ["admin", "team", "client"] as Key[]) {
      const site = await dbs[key]
        .from("sites")
        .insert({ organisation_id: orgA, company_id: companyA1 });
      expect(site.error?.code, `${key} site`).toBe("42501");
      const version = await dbs[key].from("site_versions").insert({
        organisation_id: orgA,
        site_id: siteA1,
        version: 2,
        spec: { schemaVersion: 1, meta: { version: 2 } },
        author_id: ids[key],
      });
      expect(version.error?.code, `${key} version`).toBe("42501");
    }
  });

  it("nobody deletes content with their own session, a client least of all", async () => {
    for (const key of ["admin", "team", "client"] as Key[]) {
      // A column every row has, for the filter a delete needs.
      for (const [table, column] of [
        ["organisations", "id"],
        ["companies", "id"],
        ["sites", "id"],
        ["site_versions", "id"],
        ["memberships", "user_id"],
        ["organisation_settings", "organisation_id"],
        ["ai_usage", "id"],
      ]) {
        const r = await dbs[key].from(table).delete().not(column, "is", null);
        // No DELETE privilege at all: refused, not just hidden.
        expect(r.error?.code, `${key} ${table}`).toBe("42501");
      }
    }
    // Everything is still there.
    const { rows } = await withPg((pg) =>
      pg.query(
        "select (select count(*) from public.sites where id = any($1::uuid[]))::int as n",
        [[siteA1, siteA2, siteB]],
      ),
    );
    expect(rows[0].n).toBe(3);
  });

  it("only an admin manages assignments, and not across organisations", async () => {
    const row = {
      organisation_id: orgA,
      company_id: companyA2,
      user_id: ids.team,
    };
    for (const key of ["team", "client", "team2", "outsider"] as Key[]) {
      const r = await dbs[key].from("company_assignments").insert(row);
      expect(r.error?.code, key).toBe("42501");
    }
    expect(
      (await dbs.admin.from("company_assignments").insert(row)).error,
    ).toBeNull();
    // Now the team member sees the second company.
    expect(
      idsOf((await dbs.team.from("companies").select("id")).data),
    ).toContain(companyA2);
    // A person who is not a member of the organisation is refused by the foreign key.
    const stranger = await dbs.admin.from("company_assignments").insert({
      ...row,
      user_id: ids.outsider,
    });
    expect(stranger.error?.code).toBe("23503");
    // Removing it: the team member cannot, the admin can.
    const byTeam = await dbs.team
      .from("company_assignments")
      .delete()
      .eq("company_id", companyA2)
      .eq("user_id", ids.team)
      .select("user_id");
    // The privilege exists, the policy hides the row: nothing is removed.
    expect(byTeam.error).toBeNull();
    expect(byTeam.data).toEqual([]);
    const byAdmin = await dbs.admin
      .from("company_assignments")
      .delete()
      .eq("company_id", companyA2)
      .eq("user_id", ids.team)
      .select("user_id");
    expect(byAdmin.data).toHaveLength(1);
    expect(
      idsOf((await dbs.team.from("companies").select("id")).data),
    ).not.toContain(companyA2);
  });

  it("only an admin grants capabilities and sections, and a client can never be given delete", async () => {
    const cap = (user: string, capability: string) => ({
      organisation_id: orgA,
      company_id: companyA1,
      user_id: user,
      capability,
    });
    for (const key of ["team", "client"] as Key[]) {
      const r = await dbs[key]
        .from("capability_grants")
        .insert(cap(ids.team, "publish"));
      expect(r.error?.code, key).toBe("42501");
    }
    expect(
      (
        await dbs.admin
          .from("capability_grants")
          .insert(cap(ids.team, "publish"))
      ).error,
    ).toBeNull();
    expect(
      (
        await dbs.admin
          .from("capability_grants")
          .insert(cap(ids.team, "delete"))
      ).error,
    ).toBeNull();
    // The client may hold other rights on the company, never delete.
    const clientDelete = await dbs.admin
      .from("capability_grants")
      .insert(cap(ids.client, "delete"));
    // The trigger (P5.4) answers before the policy does; either way it is refused.
    expect(clientDelete.error?.code).toBe("23001");
    // The team member sees their own grants, the client sees none of theirs.
    const own = await dbs.team.from("capability_grants").select("capability");
    expect(sorted((own.data ?? []).map((r) => r.capability))).toEqual([
      "delete",
      "publish",
    ]);
    expect(
      (await dbs.client.from("capability_grants").select("capability")).data,
    ).toEqual([]);

    const section = {
      organisation_id: orgA,
      company_id: companyA1,
      site_id: siteA1,
      user_id: ids.team,
      section_id: "hero-1",
    };
    expect(
      (await dbs.team.from("section_grants").insert(section)).error?.code,
    ).toBe("42501");
    expect(
      (await dbs.admin.from("section_grants").insert(section)).error,
    ).toBeNull();
    expect(
      (await dbs.team.from("section_grants").select("section_id")).data,
    ).toEqual([{ section_id: "hero-1" }]);
    // A grant cannot be changed in place (no update privilege).
    const upd = await dbs.admin
      .from("section_grants")
      .update({ section_id: "other" })
      .eq("site_id", siteA1);
    expect(upd.error?.code).toBe("42501");
    // The other organisation's admin can neither read nor remove them.
    const gone = await dbs.outsider
      .from("section_grants")
      .delete()
      .eq("site_id", siteA1)
      .select("section_id");
    expect(gone.data ?? []).toEqual([]);
    const removed = await dbs.admin
      .from("section_grants")
      .delete()
      .eq("site_id", siteA1)
      .select("section_id");
    expect(removed.data).toHaveLength(1);
  });
});
