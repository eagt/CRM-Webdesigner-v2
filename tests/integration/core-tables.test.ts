import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import {
  ORG_IDS,
  setupRlsFixture,
  signInAs,
  teardownRlsFixture,
} from "../helpers/rls";
import { tablesWithoutRls } from "../helpers/rls-audit";
import { anonClient, serviceClient, withPg } from "../helpers/supabase";
import { failure, inRolledBackTx } from "../helpers/transaction";

// P1.5: organisations, companies, sites, site_versions. Tests that write data
// run inside a transaction that is always rolled back, so nothing is left
// behind (site_versions rows can never be deleted, by design).

const AGENCY_ID = "00000000-0000-4000-8000-000000000001";
const TABLES = [
  "organisations",
  "companies",
  "sites",
  "site_versions",
] as const;
const TENANT_TABLES = ["companies", "sites", "site_versions"] as const;

/** A spec shaped like what the repository will write (only what the DB checks). */
function specFor(version: number, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    schemaVersion: 1,
    meta: { id: "site", version },
    ...extra,
  });
}

interface Ids {
  org: string;
  company: string;
  site: string;
  user: string;
}

/** Insert a second organisation, one company, one site and one auth user. */
async function seedTree(db: Client): Promise<Ids> {
  const ids: Ids = {
    org: randomUUID(),
    company: randomUUID(),
    site: randomUUID(),
    user: randomUUID(),
  };
  await db.query("insert into auth.users (id) values ($1)", [ids.user]);
  await db.query(
    "insert into public.organisations (id, name) values ($1, 'T')",
    [ids.org],
  );
  await db.query(
    "insert into public.companies (id, organisation_id, name) values ($1, $2, 'P')",
    [ids.company, ids.org],
  );
  await db.query(
    "insert into public.sites (id, organisation_id, company_id) values ($1, $2, $3)",
    [ids.site, ids.org, ids.company],
  );
  return ids;
}

function insertVersion(db: Client, ids: Ids, version: number, spec?: string) {
  return db.query(
    `insert into public.site_versions
       (organisation_id, site_id, version, spec, author_id, change_summary)
     values ($1, $2, $3, $4::jsonb, $5, 'test')`,
    [ids.org, ids.site, version, spec ?? specFor(version), ids.user],
  );
}

describe("organisation #1 (seed)", () => {
  it("exists after a reset, with a name", async () => {
    const { data, error } = await serviceClient()
      .from("organisations")
      .select("id, name")
      .eq("id", AGENCY_ID);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data?.[0].name.trim()).not.toBe("");
  });

  it("is the only organisation in a freshly reset database", async () => {
    const { rows } = await withPg((db) =>
      db.query("select id from public.organisations"),
    );
    expect(rows.map((r) => r.id)).toEqual([AGENCY_ID]);
  });
});

describe("table shape", () => {
  const columns = async (table: string) => {
    const { rows } = await withPg((db) =>
      db.query<{ column_name: string; data_type: string; is_nullable: string }>(
        `select column_name, data_type, is_nullable
         from information_schema.columns
         where table_schema = 'public' and table_name = $1
         order by column_name`,
        [table],
      ),
    );
    return Object.fromEntries(
      rows.map((r) => [
        r.column_name,
        `${r.data_type}${r.is_nullable === "NO" ? " not null" : ""}`,
      ]),
    );
  };

  it("organisations", async () => {
    expect(await columns("organisations")).toEqual({
      created_at: "timestamp with time zone not null",
      id: "uuid not null",
      name: "text not null",
    });
  });

  it("companies", async () => {
    expect(await columns("companies")).toEqual({
      archived_at: "timestamp with time zone",
      client_text_edits: "boolean not null",
      created_at: "timestamp with time zone not null",
      id: "uuid not null",
      name: "text not null",
      organisation_id: "uuid not null",
    });
  });

  it("sites", async () => {
    expect(await columns("sites")).toEqual({
      archived_at: "timestamp with time zone",
      created_at: "timestamp with time zone not null",
      id: "uuid not null",
      organisation_id: "uuid not null",
      company_id: "uuid not null",
      published_changed_at: "timestamp with time zone",
      published_changed_by: "uuid",
      published_version: "integer",
    });
  });

  it("site_versions", async () => {
    expect(await columns("site_versions")).toEqual({
      author_id: "uuid not null",
      change_summary: "text not null",
      created_at: "timestamp with time zone not null",
      id: "uuid not null",
      organisation_id: "uuid not null",
      site_id: "uuid not null",
      spec: "jsonb not null",
      version: "integer not null",
    });
  });

  it.each(TENANT_TABLES)(
    "%s.organisation_id is a foreign key to organisations",
    async (table) => {
      const { rows } = await withPg((db) =>
        db.query(
          `select 1
           from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
           where c.contype = 'f'
             and c.conrelid = ('public.' || $1)::regclass
             and c.confrelid = 'public.organisations'::regclass
             and a.attname = 'organisation_id'`,
          [table],
        ),
      );
      expect(rows.length).toBeGreaterThan(0);
    },
  );

  it("every foreign key restricts deletes (no cascade can remove history)", async () => {
    const { rows } = await withPg((db) =>
      db.query<{ conname: string; confdeltype: string }>(
        `select conname, confdeltype from pg_constraint
         where contype = 'f' and connamespace = 'public'::regnamespace`,
      ),
    );
    // 3 organisation_id, 2 composite parent links, 1 author (P1.5), the
    // organisation_settings -> organisations link (P1.5a), and the five of
    // ai_usage (P3.7): organisation, author, and its company, its site and
    // that site's company; ai_provider_settings (P3.7a): organisation and the
    // person who changed it; memberships (P4.4): organisation and user; the
    // access tables (P5.2): three on assignments (company, member, assigner),
    // three on capability grants (assignment, company, grantor) and four on
    // section grants (assignment, site, company, grantor); and review_comments
    // (P6.2): company, site, version, author membership, parent, author, resolver;
    // company_notes (P6.3): company, author membership, author; and
    // review_events (P6.4): company, site, version, actor membership, actor;
    // and export_events (P9.8): the same five; and sites (P11.1): the
    // published version (clears only that column when a version is deleted,
    // which the erasure functions need) and who changed it (clears when the
    // person is erased); and site_domains (P11.3): the organisation and the
    // site, the second of which cascades (the erasure functions delete sites,
    // and a site's domain claims go with it; they are not history); and
    // text_edits (P11.5): company, site, version, author membership, decider
    // membership, author, decider.
    expect(rows).toHaveLength(57);
    expect(
      rows
        .filter((r) => r.confdeltype !== "r")
        .map((r) => r.conname)
        .sort(),
    ).toEqual([
      "site_domains_site_fkey",
      "sites_published_changed_by_fkey",
      "sites_published_version_fkey",
    ]);
  });

  it("every table in public has RLS on", async () => {
    expect(await withPg(tablesWithoutRls)).toEqual([]);
  });
});

describe("organisation_id rules", () => {
  it.each(TENANT_TABLES)("%s rejects a null organisation_id", async (table) => {
    await inRolledBackTx(async (db) => {
      const ids = await seedTree(db);
      const sql = {
        companies:
          "insert into public.companies (organisation_id, name) values (null, 'x')",
        sites: `insert into public.sites (organisation_id, company_id) values (null, '${ids.company}')`,
        site_versions: `insert into public.site_versions (organisation_id, site_id, version, spec, author_id)
                        values (null, '${ids.site}', 1, '${specFor(1)}', '${ids.user}')`,
      }[table];
      expect((await failure(db, sql)).code).toBe("23502");
    });
  });

  it("a company must belong to an existing organisation", async () => {
    await inRolledBackTx(async (db) => {
      const e = await failure(
        db,
        "insert into public.companies (organisation_id, name) values ($1, 'x')",
        [randomUUID()],
      );
      expect(e.code).toBe("23503");
    });
  });

  it("a site cannot point at a company of another organisation", async () => {
    await inRolledBackTx(async (db) => {
      const a = await seedTree(db);
      const e = await failure(
        db,
        "insert into public.sites (organisation_id, company_id) values ($1, $2)",
        [AGENCY_ID, a.company],
      );
      expect(e.code).toBe("23503");
    });
  });

  it("a version cannot point at a site of another organisation", async () => {
    await inRolledBackTx(async (db) => {
      const a = await seedTree(db);
      const e = await failure(
        db,
        `insert into public.site_versions (organisation_id, site_id, version, spec, author_id)
         values ($1, $2, 1, $3::jsonb, $4)`,
        [AGENCY_ID, a.site, specFor(1), a.user],
      );
      expect(e.code).toBe("23503");
    });
  });

  it("blank names are rejected", async () => {
    await inRolledBackTx(async (db) => {
      const e1 = await failure(
        db,
        "insert into public.organisations (name) values ('  ')",
      );
      const e2 = await failure(
        db,
        "insert into public.companies (organisation_id, name) values ($1, '')",
        [AGENCY_ID],
      );
      expect([e1.code, e2.code]).toEqual(["23514", "23514"]);
    });
  });
});

describe("site_versions", () => {
  it("accepts a version whose spec matches the row", async () => {
    await inRolledBackTx(async (db) => {
      const ids = await seedTree(db);
      await insertVersion(db, ids, 1);
      await insertVersion(db, ids, 2);
      const { rows } = await db.query(
        "select version, change_summary from public.site_versions order by version",
      );
      expect(rows).toEqual([
        { version: 1, change_summary: "test" },
        { version: 2, change_summary: "test" },
      ]);
    });
  });

  it("rejects a duplicate version number for the same site", async () => {
    await inRolledBackTx(async (db) => {
      const ids = await seedTree(db);
      await insertVersion(db, ids, 1);
      const e = await failure(
        db,
        `insert into public.site_versions (organisation_id, site_id, version, spec, author_id)
         values ($1, $2, 1, $3::jsonb, $4)`,
        [ids.org, ids.site, specFor(1), ids.user],
      );
      expect(e.code).toBe("23505");
    });
  });

  it("allows the same version number on a different site", async () => {
    await inRolledBackTx(async (db) => {
      const ids = await seedTree(db);
      const other = randomUUID();
      await db.query(
        "insert into public.sites (id, organisation_id, company_id) values ($1, $2, $3)",
        [other, ids.org, ids.company],
      );
      await insertVersion(db, ids, 1);
      await insertVersion(db, { ...ids, site: other }, 1);
    });
  });

  it.each([
    ["version below 1", 0, specFor(0)],
    ["a spec that is not an object", 1, "[]"],
    [
      "a spec without schemaVersion",
      1,
      JSON.stringify({ meta: { version: 1 } }),
    ],
    [
      "a string schemaVersion",
      1,
      JSON.stringify({ schemaVersion: "1", meta: { version: 1 } }),
    ],
    ["no meta.version", 1, JSON.stringify({ schemaVersion: 1, meta: {} })],
    ["a meta.version that differs from the row", 2, specFor(1)],
    ["a spec over 2 MiB", 1, specFor(1, { pad: "x".repeat(2 * 1024 * 1024) })],
  ] as [string, number, string][])(
    "rejects %s",
    async (_name, version, spec) => {
      await inRolledBackTx(async (db) => {
        const ids = await seedTree(db);
        const e = await failure(
          db,
          `insert into public.site_versions (organisation_id, site_id, version, spec, author_id)
           values ($1, $2, $3, $4::jsonb, $5)`,
          [ids.org, ids.site, version, spec, ids.user],
        );
        expect(e.code).toBe("23514");
      });
    },
  );

  it("rejects an author that is not an auth user", async () => {
    await inRolledBackTx(async (db) => {
      const ids = await seedTree(db);
      const e = await failure(
        db,
        `insert into public.site_versions (organisation_id, site_id, version, spec, author_id)
         values ($1, $2, 1, $3::jsonb, $4)`,
        [ids.org, ids.site, specFor(1), randomUUID()],
      );
      expect(e.code).toBe("23503");
    });
  });

  describe("is immutable", () => {
    it("cannot be updated (table owner)", async () => {
      await inRolledBackTx(async (db) => {
        const ids = await seedTree(db);
        await insertVersion(db, ids, 1);
        const e = await failure(
          db,
          "update public.site_versions set change_summary = 'edited'",
        );
        expect(e.code).toBe("23001");
        expect(e.message).toMatch(/immutable/);
      });
    });

    it("cannot be deleted (table owner)", async () => {
      await inRolledBackTx(async (db) => {
        const ids = await seedTree(db);
        await insertVersion(db, ids, 1);
        const e = await failure(db, "delete from public.site_versions");
        expect(e.code).toBe("23001");
      });
    });

    it("cannot be truncated, directly or by TRUNCATE sites CASCADE", async () => {
      await inRolledBackTx(async (db) => {
        const ids = await seedTree(db);
        await insertVersion(db, ids, 1);
        // Refused either by the immutability trigger (23001) or, once another
        // table refers to the table (review_comments, P6.2), by Postgres itself
        // before any trigger runs (0A000). Either way nothing is truncated.
        const refused = ["23001", "0A000"];
        expect(refused).toContain(
          (await failure(db, "truncate public.site_versions")).code,
        );
        expect(refused).toContain(
          (await failure(db, "truncate public.sites cascade")).code,
        );
      });
    });

    it("blocks service_role through the trigger even if it were granted update and delete", async () => {
      await inRolledBackTx(async (db) => {
        const ids = await seedTree(db);
        await insertVersion(db, ids, 1);
        await db.query(
          "grant update, delete on public.site_versions to service_role",
        );
        await db.query("set local role service_role");
        const upd = await failure(
          db,
          "update public.site_versions set version = 9",
        );
        const del = await failure(db, "delete from public.site_versions");
        expect([upd.code, del.code]).toEqual(["23001", "23001"]);
      });
    });

    it("service_role has no update, delete or truncate privilege to begin with", async () => {
      const { rows } = await withPg((db) =>
        db.query<{ priv: string; allowed: boolean }>(
          `select p as priv,
                  has_table_privilege('service_role', 'public.site_versions', p) as allowed
           from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) as p`,
        ),
      );
      expect(Object.fromEntries(rows.map((r) => [r.priv, r.allowed]))).toEqual({
        SELECT: true,
        INSERT: true,
        UPDATE: false,
        DELETE: false,
        TRUNCATE: false,
      });
    });

    it("service_role over the API cannot change or delete a row", async () => {
      // The row would have to be committed to test over HTTP; instead assert
      // the API error on a row id that does not exist: the privilege check
      // happens before any row is looked at.
      const api = serviceClient();
      const upd = await api
        .from("site_versions")
        .update({ change_summary: "x" })
        .eq("id", randomUUID());
      const del = await api
        .from("site_versions")
        .delete()
        .eq("id", randomUUID());
      expect(upd.error?.code).toBe("42501");
      expect(del.error?.code).toBe("42501");
    });
  });
});

describe("deleting parents cannot remove version history", () => {
  it("a site with versions cannot be deleted", async () => {
    await inRolledBackTx(async (db) => {
      const ids = await seedTree(db);
      await insertVersion(db, ids, 1);
      const e = await failure(db, "delete from public.sites where id = $1", [
        ids.site,
      ]);
      expect(e.code).toBe("23503");
      const { rows } = await db.query("select 1 from public.site_versions");
      expect(rows).toHaveLength(1);
    });
  });

  it("a company with sites cannot be deleted, so neither can its history", async () => {
    await inRolledBackTx(async (db) => {
      const ids = await seedTree(db);
      await insertVersion(db, ids, 1);
      const e = await failure(
        db,
        "delete from public.companies where id = $1",
        [ids.company],
      );
      expect(e.code).toBe("23503");
    });
  });

  it("an organisation with companies cannot be deleted", async () => {
    await inRolledBackTx(async (db) => {
      const ids = await seedTree(db);
      const e = await failure(
        db,
        "delete from public.organisations where id = $1",
        [ids.org],
      );
      expect(e.code).toBe("23503");
    });
  });

  it("a user who authored a version cannot be deleted", async () => {
    await inRolledBackTx(async (db) => {
      const ids = await seedTree(db);
      await insertVersion(db, ids, 1);
      const e = await failure(db, "delete from auth.users where id = $1", [
        ids.user,
      ]);
      expect(e.code).toBe("23503");
    });
  });

  it("a site or company with no history can still be deleted", async () => {
    await inRolledBackTx(async (db) => {
      const ids = await seedTree(db);
      await db.query("delete from public.sites where id = $1", [ids.site]);
      await db.query("delete from public.companies where id = $1", [
        ids.company,
      ]);
      await db.query("delete from public.organisations where id = $1", [
        ids.org,
      ]);
    });
  });
});

describe("what anon and authenticated can do with the four tables", () => {
  // anon: nothing. authenticated (P5.3): read all four, make a company; the
  // policies decide which rows, `rls-policies.test.ts` proves them.
  it.each([
    ["anon", {}],
    [
      "authenticated",
      {
        organisations: ["SELECT"],
        // INSERT and UPDATE on companies are column-level (below), not table-level.
        companies: ["SELECT"],
        sites: ["SELECT"],
        site_versions: ["SELECT"],
      },
    ],
  ])(
    "%s has only the table privileges %j",
    async (role, expected: Record<string, string[]>) => {
      const { rows } = await withPg((db) =>
        db.query<{ t: string; p: string; allowed: boolean }>(
          `select t, p, has_table_privilege($1, 'public.' || t, p) as allowed
           from unnest($2::text[]) as t,
                unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as p`,
          [role, [...TABLES]],
        ),
      );
      const allowed: Record<string, string[]> = {};
      for (const r of rows.filter((r) => r.allowed)) {
        (allowed[r.t] ??= []).push(r.p);
      }
      for (const list of Object.values(allowed)) list.sort();
      expect(allowed).toEqual(expected);
    },
  );

  it("authenticated may insert only a company's organisation and name, and rename it, nothing else", async () => {
    const { rows } = await withPg((db) =>
      db.query<{ c: string; i: boolean; u: boolean }>(
        `select c,
                has_column_privilege('authenticated', 'public.companies', c, 'INSERT') as i,
                has_column_privilege('authenticated', 'public.companies', c, 'UPDATE') as u
         from unnest(array['id','organisation_id','name','created_at','archived_at']) as c`,
      ),
    );
    const by = Object.fromEntries(rows.map((r) => [r.c, [r.i, r.u]]));
    expect(by).toEqual({
      id: [false, false],
      organisation_id: [true, false],
      name: [true, true],
      created_at: [false, false],
      archived_at: [false, false],
    });
  });

  it.each(["anon", "authenticated"])(
    "%s is refused by RLS alone, even if it were granted every privilege",
    async (role) => {
      await inRolledBackTx(async (db) => {
        const ids = await seedTree(db);
        await insertVersion(db, ids, 1);
        for (const table of TABLES) {
          await db.query(`grant all on public.${table} to ${role}`);
        }
        await db.query(`set local role ${role}`);
        for (const table of TABLES) {
          const read = await db.query(`select * from public.${table}`);
          expect(read.rows, `${role} read ${table}`).toEqual([]);
        }
        expect(
          (
            await failure(
              db,
              "insert into public.organisations (name) values ('x')",
            )
          ).code,
        ).toBe("42501");
        const upd = await db.query("update public.companies set name = 'x'");
        const del = await db.query("delete from public.sites");
        expect([upd.rowCount, del.rowCount]).toEqual([0, 0]);
      });
    },
  );

  it("anon over the API is refused", async () => {
    const db = anonClient();
    for (const table of TABLES) {
      const read = await db.from(table).select("id");
      expect(read.error?.code, `anon read ${table}`).toBe("42501");
      const write = await db.from(table).insert({});
      expect(write.error?.code, `anon write ${table}`).toBe("42501");
    }
  });

  describe("a signed-in user over the API", () => {
    beforeAll(setupRlsFixture);
    afterAll(teardownRlsFixture);

    it("sees nothing and writes nothing without a membership in the real tables, an admin of the fixture organisation included", async () => {
      for (const persona of ["admin", "client", "outsider"] as const) {
        const db = await signInAs(persona);
        for (const table of TABLES) {
          const read = await db.from(table).select("id");
          expect(read.error, `${persona} read ${table}`).toBeNull();
          expect(read.data, `${persona} read ${table}`).toEqual([]);
        }
        // Not a member of the organisation: the policy refuses a new company.
        const company = await db
          .from("companies")
          .insert({ organisation_id: ORG_IDS.A, name: "x" });
        expect(company.error?.code, `${persona} company`).toBe("42501");
        // No privilege at all to write these.
        for (const table of ["organisations", "sites", "site_versions"]) {
          const write = await db.from(table).insert({});
          expect(write.error?.code, `${persona} write ${table}`).toBe("42501");
        }
      }
    });
  });
});
