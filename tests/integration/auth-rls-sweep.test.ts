import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GenerationActor } from "@/crm/generation/actor";
import { latestVersionFor } from "@/crm/latest-version";
import { SiteFixtures } from "../helpers/site-fixtures";
import {
  anonClient,
  serviceClient,
  serviceDb,
  supabaseConfig,
  withPg,
} from "../helpers/supabase";

// X.3h: the sweep. One grid over EVERY table of the public schema, with real
// sign-ins (PostgREST and a user's JWT), for each of: signed out, the
// administrator, a team member on the company, a team member NOT on it, a
// client on it, a client of ANOTHER company in the same organisation, and the
// administrator of another organisation. The per-table detail (what each
// policy lets through) is in the files named in docs/security-matrix.md; this
// file proves the two things that must hold for every table at once:
//   1. a new table cannot ship without a decision here (and without RLS);
//   2. the cells nobody had written: signed out, an unassigned team member, a
//      client of another company, and "delete" for every table.
// Then the one real gap it found: `latestVersionFor` (see the last block).

const fixtures = new SiteFixtures();
const admin = serviceClient();
const db = serviceDb();
const PASSWORD = "auth-rls-sweep-password-1";
const spec = { schemaVersion: 1, meta: { version: 1 } };

const PEOPLE = [
  "admin",
  "team",
  "stranger",
  "client",
  "otherClient",
  "outsider",
] as const;
type Person = (typeof PEOPLE)[number];
const ids = {} as Record<Person, string>;
const sessions = {} as Record<Person, SupabaseClient>;

let orgA: string;
let orgB: string;
let companyA1: string; // team and client assigned
let companyA2: string; // otherClient assigned, nobody else but the admin
let companyB: string;
let siteA1: string;
let siteA2: string;

/**
 * Every table of `public`: the column that names the organisation, and whether
 * a signed-in person's session may delete rows at all (only the access tables,
 * and only for the administrator of the organisation). Adding a table without
 * a line here fails the first test.
 */
const TABLES: Record<string, { org: string; adminMayDelete: boolean }> = {
  ai_provider_settings: { org: "organisation_id", adminMayDelete: false },
  ai_usage: { org: "organisation_id", adminMayDelete: false },
  capability_grants: { org: "organisation_id", adminMayDelete: true },
  companies: { org: "organisation_id", adminMayDelete: false },
  company_assignments: { org: "organisation_id", adminMayDelete: true },
  company_notes: { org: "organisation_id", adminMayDelete: false },
  email_outbox: { org: "organisation_id", adminMayDelete: false },
  export_events: { org: "organisation_id", adminMayDelete: false },
  memberships: { org: "organisation_id", adminMayDelete: false },
  organisation_settings: { org: "organisation_id", adminMayDelete: false },
  organisations: { org: "id", adminMayDelete: false },
  review_comments: { org: "organisation_id", adminMayDelete: false },
  review_events: { org: "organisation_id", adminMayDelete: false },
  section_grants: { org: "organisation_id", adminMayDelete: true },
  site_domains: { org: "organisation_id", adminMayDelete: false },
  site_versions: { org: "organisation_id", adminMayDelete: false },
  text_edits: { org: "organisation_id", adminMayDelete: false },
  sites: { org: "organisation_id", adminMayDelete: false },
};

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
  for (const key of PEOPLE) {
    const email = `x3h-${key}-${run}@example.test`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    });
    if (error) throw error;
    ids[key] = data.user.id;
    sessions[key] = await signedIn(email);
  }
  orgA = await fixtures.organisation();
  orgB = await fixtures.organisation();
  await fixtures.member(orgA, ids.admin, "admin");
  await fixtures.member(orgA, ids.team, "team");
  await fixtures.member(orgA, ids.stranger, "team");
  await fixtures.member(orgA, ids.client, "client");
  await fixtures.member(orgA, ids.otherClient, "client");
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
  await site(orgB, companyB);
  await fixtures.limits(orgA, {});
  await fixtures.limits(orgB, {});
  await withPg(async (pg) => {
    await pg.query(
      `insert into public.company_assignments (organisation_id, company_id, user_id)
       values ($1, $2, $3), ($1, $2, $4), ($1, $5, $6)`,
      [orgA, companyA1, ids.team, ids.client, companyA2, ids.otherClient],
    );
    await pg.query(
      `insert into public.capability_grants (organisation_id, company_id, user_id, capability)
       values ($1, $2, $3, 'publish')`,
      [orgA, companyA1, ids.team],
    );
    await pg.query(
      `insert into public.section_grants (organisation_id, company_id, site_id, user_id, section_id)
       values ($1, $2, $3, $4, 'hero')`,
      [orgA, companyA1, siteA1, ids.team],
    );
    await pg.query(
      `insert into public.company_notes (organisation_id, company_id, author_id, body)
       values ($1, $2, $3, 'a note')`,
      [orgA, companyA1, ids.admin],
    );
    await pg.query(
      "update public.companies set client_text_edits = true where id = $1",
      [companyA1],
    );
    await pg.query(
      `insert into public.text_edits (organisation_id, company_id, site_id, base_version, section_id, path, before_text, after_text, author_id)
       values ($1, $2, $3, 1, 'hero', 'heading', 'old', 'new', $4)`,
      [orgA, companyA1, siteA1, ids.client],
    );
    await pg.query(
      `insert into public.site_domains (organisation_id, site_id, host, verification_token)
       values ($1, $2, 'sweep.example', $3)`,
      [orgA, siteA1, "s".repeat(48)],
    );
    await pg.query(
      `insert into public.ai_usage (organisation_id, company_id, site_id, author_id, kind, reserved_tokens)
       values ($1, $2, $3, $4, 'all', 10)`,
      [orgA, companyA1, siteA1, ids.admin],
    );
  });
});

afterAll(async () => {
  await fixtures.cleanup();
  for (const id of Object.values(ids)) await admin.auth.admin.deleteUser(id);
});

/** Rows of organisation A in a table, counted with the owner's connection. */
async function rowsOfA(table: string): Promise<number> {
  const column = TABLES[table].org;
  return withPg(async (pg) => {
    const r = await pg.query(
      `select count(*)::int as n from public.${table} where ${column} = $1`,
      [orgA],
    );
    return r.rows[0].n as number;
  });
}

describe("every table is accounted for", () => {
  it("each table of the public schema is in the grid and has row-level security on", async () => {
    const found = await withPg(async (pg) => {
      const r = await pg.query<{ relname: string; relrowsecurity: boolean }>(`
        select c.relname, c.relrowsecurity
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition
        order by c.relname`);
      return r.rows;
    });
    expect(found.map((t) => t.relname).sort()).toEqual(
      Object.keys(TABLES).sort(),
    );
    expect(found.filter((t) => !t.relrowsecurity)).toEqual([]);
  });
});

describe("signed out", () => {
  it("is refused on every table, for reading, inserting, updating and deleting", async () => {
    const anon = anonClient();
    for (const table of Object.keys(TABLES)) {
      const read = await anon.from(table).select("*").limit(1);
      expect(read.error?.code, `${table} select`).toBe("42501");
      const insert = await anon.from(table).insert({});
      expect(insert.error?.code, `${table} insert`).toBe("42501");
      const update = await anon
        .from(table)
        .update({})
        .not("created_at", "is", null);
      expect(update.error, `${table} update`).not.toBeNull();
      const del = await anon
        .from(table)
        .delete()
        .not(TABLES[table].org, "is", null);
      expect(del.error?.code, `${table} delete`).toBe("42501");
    }
  });
});

describe("delete, for every table and every person", () => {
  it("removes nothing anywhere, except the administrator's own access rows (clients never delete)", async () => {
    for (const person of PEOPLE) {
      // The administrator's own deletes are tested in rls-policies.test.ts
      // (assignments and grants); here the rest of the people must remove none.
      if (person === "admin") continue;
      for (const table of Object.keys(TABLES)) {
        const before = await rowsOfA(table);
        expect(before, `${table} was seeded`).toBeGreaterThanOrEqual(
          [
            "email_outbox",
            "ai_provider_settings",
            "export_events",
            "review_events",
            "review_comments",
          ].includes(table)
            ? 0
            : 1,
        );
        const col = TABLES[table].org;
        const out = await sessions[person]
          .from(table)
          .delete()
          .eq(col, orgA)
          .select();
        // Either refused outright, or it matched no row the person may see.
        expect(out.data ?? [], `${person} deleted from ${table}`).toEqual([]);
        expect(await rowsOfA(table), `${person} ${table}`).toBe(before);
      }
    }
  });

  it("the other organisation's administrator cannot delete organisation A's access rows either", async () => {
    for (const table of Object.keys(TABLES).filter(
      (t) => TABLES[t].adminMayDelete,
    )) {
      const before = await rowsOfA(table);
      const out = await sessions.outsider
        .from(table)
        .delete()
        .eq(TABLES[table].org, orgA)
        .select();
      expect(out.data ?? []).toEqual([]);
      expect(await rowsOfA(table)).toBe(before);
    }
  });

  it("not even the administrator deletes a company, a site, a version, a note or a log row", async () => {
    for (const table of Object.keys(TABLES).filter(
      (t) => !TABLES[t].adminMayDelete,
    )) {
      const before = await rowsOfA(table);
      const out = await sessions.admin
        .from(table)
        .delete()
        .eq(TABLES[table].org, orgA)
        .select();
      expect(out.data ?? [], table).toEqual([]);
      expect(await rowsOfA(table), table).toBe(before);
    }
  });
});

describe("reading, for the people the other files do not cover", () => {
  const idsOf = (rows: { id: string }[] | null) =>
    (rows ?? []).map((r) => r.id).sort();

  it("a team member not on the company, and a client of another company, see nothing of it", async () => {
    for (const person of ["stranger", "otherClient"] as const) {
      const sites = await sessions[person]
        .from("sites")
        .select("id")
        .eq("id", siteA1);
      expect(sites.data, `${person} sites`).toEqual([]);
      const versions = await sessions[person]
        .from("site_versions")
        .select("site_id")
        .eq("site_id", siteA1);
      expect(versions.data, `${person} versions`).toEqual([]);
      const notes = await sessions[person]
        .from("company_notes")
        .select("id")
        .eq("company_id", companyA1);
      expect(notes.data, `${person} notes`).toEqual([]);
      const company = await sessions[person]
        .from("companies")
        .select("id")
        .eq("id", companyA1);
      expect(company.data, `${person} company`).toEqual([]);
      const grants = await sessions[person]
        .from("capability_grants")
        .select("user_id")
        .eq("company_id", companyA1);
      expect(grants.data, `${person} grants`).toEqual([]);
    }
  });

  it("the client of another company sees their own company and not this one's", async () => {
    const rows = await sessions.otherClient
      .from("companies")
      .select("id")
      .in("id", [companyA1, companyA2]);
    expect(idsOf(rows.data)).toEqual([companyA2]);
    const sites = await sessions.otherClient
      .from("sites")
      .select("id")
      .in("id", [siteA1, siteA2]);
    expect(idsOf(sites.data)).toEqual([siteA2]);
  });

  it("no client and no team member reads the usage log, the AI settings, the email queue or the organisation's settings", async () => {
    for (const person of [
      "team",
      "stranger",
      "client",
      "otherClient",
    ] as const) {
      for (const table of [
        "ai_usage",
        "ai_provider_settings",
        "email_outbox",
        "organisation_settings",
      ]) {
        const out = await sessions[person].from(table).select("*");
        expect(out.data ?? [], `${person} ${table}`).toEqual([]);
      }
    }
  });
});

describe("latestVersionFor: the company, not only the organisation", () => {
  const actorOf = (person: Person, companyId: string): GenerationActor => ({
    db,
    organisationId: orgA,
    companyId,
    authorId: ids[person],
  });

  it("answers the people who may see the company's site", async () => {
    for (const person of ["admin", "team", "client"] as const) {
      expect(
        await latestVersionFor(actorOf(person, companyA1), { siteId: siteA1 }),
        person,
      ).toEqual({ ok: true, version: 1 });
    }
  });

  it("says 'not found' to a team member not on the company, to a client of another company, and to another organisation", async () => {
    for (const person of ["stranger", "otherClient"] as const) {
      expect(
        await latestVersionFor(actorOf(person, companyA2), { siteId: siteA1 }),
        person,
      ).toEqual({ ok: false, reason: "not-found" });
    }
    expect(
      await latestVersionFor(
        { ...actorOf("outsider", companyB), organisationId: orgB },
        { siteId: siteA1 },
      ),
    ).toEqual({ ok: false, reason: "not-found" });
  });

  it("an unassigned person gets the same answer as for a site that does not exist", async () => {
    const missing = await latestVersionFor(actorOf("stranger", companyA2), {
      siteId: randomUUID(),
    });
    const hidden = await latestVersionFor(actorOf("stranger", companyA2), {
      siteId: siteA1,
    });
    expect(hidden).toEqual(missing);
  });
});
