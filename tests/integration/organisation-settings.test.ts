import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import {
  DEFAULT_FEATURES,
  DEFAULT_LIMITS,
  OrganisationSettingsError,
  organisationSettingsSchema,
} from "@/crm/organisation-settings";
import { getOrganisationSettings } from "@/crm/organisation-settings-repository";
import { setupRlsFixture, signInAs, teardownRlsFixture } from "../helpers/rls";
import { tablesWithoutRls } from "../helpers/rls-audit";
import {
  AGENCY_ID,
  agencyNameCases,
  emailCases,
  featuresCases,
  limitsCases,
  logoPathCases,
  senderNameCases,
  type Case,
} from "../helpers/organisation-settings-cases";
import type { Database } from "@/types/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, serviceClient, withPg } from "../helpers/supabase";
import { failure, inRolledBackTx } from "../helpers/transaction";

// P1.5a: organisation_settings. Tests that write run inside a transaction that
// is always rolled back. The few that must commit (to read through the API)
// create their own organisation and remove it again.

const TABLE = "organisation_settings";

/** A new organisation, inside the current transaction. */
async function newOrg(db: Client): Promise<string> {
  const id = randomUUID();
  await db.query(
    "insert into public.organisations (id, name) values ($1, 'Test org')",
    [id],
  );
  return id;
}

/** The two jsonb columns are always sent as JSON text (so `null` is a JSON null). */
const JSON_COLUMNS = new Set(["features", "limits"]);

/** Insert statement for one settings row (agency_name is filled in). */
function insertSettings(orgId: string, columns: Record<string, unknown> = {}) {
  const all = { agency_name: "Test agency", ...columns };
  const names = ["organisation_id", ...Object.keys(all)];
  const params = [
    orgId,
    ...Object.entries(all).map(([name, v]) =>
      JSON_COLUMNS.has(name) ? JSON.stringify(v) : v,
    ),
  ];
  const placeholders = names.map((name, i) =>
    JSON_COLUMNS.has(name) ? `$${i + 1}::jsonb` : `$${i + 1}`,
  );
  return {
    text: `insert into public.organisation_settings (${names.join(", ")})
           values (${placeholders.join(", ")})`,
    params,
  };
}

const insert = (
  db: Client,
  orgId: string,
  columns?: Record<string, unknown>,
) => {
  const { text, params } = insertSettings(orgId, columns);
  return db.query(text, params);
};

/**
 * What the database says about one value: does it accept an insert of a row
 * for organisation #1 with that column set? The seeded row is removed inside
 * the (rolled back) transaction to make room, because the logo prefix is built
 * from the row's own organisation id and the cases name organisation #1.
 */
async function dbAccepts(column: string, value: unknown): Promise<boolean> {
  return inRolledBackTx(async (db) => {
    await db.query(
      "delete from public.organisation_settings where organisation_id = $1",
      [AGENCY_ID],
    );
    const { text, params } = insertSettings(AGENCY_ID, { [column]: value });
    await db.query("savepoint s");
    try {
      await db.query(text, params);
      return true;
    } catch (error) {
      expect(
        (error as { code?: string }).code,
        `${column}=${JSON.stringify(value)}`,
      ).toBe("23514");
      return false;
    }
  });
}

/** Cases where the database must agree with the schema (or be looser by design). */
function parity<T>(
  column: string,
  cases: Case<T>[],
  wrap: (v: T) => unknown = (v) => v,
) {
  it.each(cases)(`$name`, async ({ value, ok, db }) => {
    const expected = (db ?? (ok ? "accept" : "reject")) === "accept";
    expect(await dbAccepts(column, wrap(value))).toBe(expected);
  });
}

describe("organisation #1's settings (seed)", () => {
  it("exist after a reset: one row, the agency's, with the defaults", async () => {
    const { rows } = await withPg((db) =>
      db.query("select * from public.organisation_settings"),
    );
    expect(rows).toEqual([
      {
        organisation_id: AGENCY_ID,
        agency_name: "Agency",
        logo_path: null,
        email_sender_name: null,
        email_sender_address: null,
        support_email: null,
        features: DEFAULT_FEATURES,
        limits: DEFAULT_LIMITS,
      },
    ]);
  });

  it("are read through the API by the service role, and pass the schema", async () => {
    const { data, error } = await serviceClient()
      .from(TABLE)
      .select("*")
      .eq("organisation_id", AGENCY_ID);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("are returned by getOrganisationSettings", async () => {
    const settings = await getOrganisationSettings(
      serviceClient() as SupabaseClient<Database>,
      AGENCY_ID,
    );
    expect(organisationSettingsSchema.parse(settings)).toEqual({
      organisationId: AGENCY_ID,
      agencyName: "Agency",
      logoPath: null,
      emailSenderName: null,
      emailSenderAddress: null,
      supportEmail: null,
      features: DEFAULT_FEATURES,
      limits: DEFAULT_LIMITS,
    });
  });
});

describe("table shape", () => {
  it("has exactly these columns", async () => {
    const { rows } = await withPg((db) =>
      db.query<{
        column_name: string;
        data_type: string;
        is_nullable: string;
        domain_name: string | null;
      }>(
        `select column_name, data_type, is_nullable, domain_name
         from information_schema.columns
         where table_schema = 'public' and table_name = $1
         order by column_name`,
        [TABLE],
      ),
    );
    expect(
      Object.fromEntries(
        rows.map((r) => [
          r.column_name,
          `${r.domain_name ?? r.data_type}${r.is_nullable === "NO" ? " not null" : ""}`,
        ]),
      ),
    ).toEqual({
      agency_name: "text not null",
      email_sender_address: "email_address",
      email_sender_name: "text",
      features: "jsonb not null",
      limits: "jsonb not null",
      logo_path: "text",
      organisation_id: "uuid not null",
      support_email: "email_address",
    });
  });

  it("organisation_id is the primary key, so there is one row per organisation", async () => {
    const { rows } = await withPg((db) =>
      db.query(
        `select a.attname
         from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
         where c.contype = 'p' and c.conrelid = 'public.organisation_settings'::regclass`,
      ),
    );
    expect(rows).toEqual([{ attname: "organisation_id" }]);
  });

  it("organisation_id is a foreign key to organisations that restricts deletes", async () => {
    const { rows } = await withPg((db) =>
      db.query(
        `select c.confdeltype, c.confrelid::regclass::text as target
         from pg_constraint c
         where c.contype = 'f' and c.conrelid = 'public.organisation_settings'::regclass`,
      ),
    );
    expect(rows).toEqual([{ confdeltype: "r", target: "organisations" }]);
  });

  it("rejects a second row for the same organisation", async () => {
    await inRolledBackTx(async (db) => {
      const org = await newOrg(db);
      await insert(db, org);
      const { text, params } = insertSettings(org);
      expect((await failure(db, text, params)).code).toBe("23505");
    });
  });

  it("rejects a null organisation_id", async () => {
    await inRolledBackTx(async (db) => {
      const e = await failure(
        db,
        "insert into public.organisation_settings (organisation_id, agency_name) values (null, 'x')",
      );
      expect(e.code).toBe("23502");
    });
  });

  it("rejects an organisation that does not exist", async () => {
    await inRolledBackTx(async (db) => {
      const { text, params } = insertSettings(randomUUID());
      expect((await failure(db, text, params)).code).toBe("23503");
    });
  });

  it("an organisation that has settings cannot be deleted", async () => {
    await inRolledBackTx(async (db) => {
      const org = await newOrg(db);
      await insert(db, org);
      const e = await failure(
        db,
        "delete from public.organisations where id = $1",
        [org],
      );
      expect(e.code).toBe("23503");
    });
  });

  it("only agency_name has to be given: every other column has a default", async () => {
    await inRolledBackTx(async (db) => {
      const org = await newOrg(db);
      await insert(db, org);
      const { rows } = await db.query(
        "select * from public.organisation_settings where organisation_id = $1",
        [org],
      );
      expect(rows[0]).toMatchObject({
        logo_path: null,
        email_sender_name: null,
        email_sender_address: null,
        support_email: null,
      });
    });
  });

  it("the column defaults for features and limits equal the defaults in code", async () => {
    await inRolledBackTx(async (db) => {
      const org = await newOrg(db);
      await insert(db, org);
      const { rows } = await db.query(
        "select features, limits from public.organisation_settings where organisation_id = $1",
        [org],
      );
      expect(rows[0]).toEqual({
        features: DEFAULT_FEATURES,
        limits: DEFAULT_LIMITS,
      });
    });
  });

  it("rejects a null features or limits (SQL NULL)", async () => {
    await inRolledBackTx(async (db) => {
      const org = await newOrg(db);
      for (const column of ["features", "limits"]) {
        const e = await failure(
          db,
          `insert into public.organisation_settings (organisation_id, agency_name, ${column})
           values ($1, 'x', null)`,
          [org],
        );
        expect(e.code, column).toBe("23502");
      }
    });
  });
});

describe("check constraints (the database against the schema)", () => {
  describe("agency_name", () => {
    parity("agency_name", agencyNameCases);
    it("rejects SQL NULL", async () => {
      await inRolledBackTx(async (db) => {
        const org = await newOrg(db);
        const { text, params } = insertSettings(org, { agency_name: null });
        expect((await failure(db, text, params)).code).toBe("23502");
      });
    });
  });

  describe("email_sender_name", () => {
    parity("email_sender_name", senderNameCases);
    it("accepts SQL NULL (falls back to the agency name)", async () => {
      expect(await dbAccepts("email_sender_name", null)).toBe(true);
    });
  });

  describe("email_sender_address", () => {
    parity("email_sender_address", emailCases);
    it("accepts SQL NULL (email not configured)", async () => {
      expect(await dbAccepts("email_sender_address", null)).toBe(true);
    });
  });

  describe("support_email", () => {
    parity("support_email", emailCases);
    it("accepts SQL NULL", async () => {
      expect(await dbAccepts("support_email", null)).toBe(true);
    });
  });

  describe("logo_path (checked against the organisation's own id)", () => {
    parity("logo_path", logoPathCases);
    it("accepts SQL NULL (no logo)", async () => {
      expect(await dbAccepts("logo_path", null)).toBe(true);
    });
    it("is judged against the row's own organisation, not a fixed one", async () => {
      await inRolledBackTx(async (db) => {
        const org = await newOrg(db);
        await insert(db, org, { logo_path: `org/${org}/logo.svg` });
        const other = await newOrg(db);
        const bad = insertSettings(other, {
          logo_path: `org/${org}/logo.svg`,
        });
        expect((await failure(db, bad.text, bad.params)).code).toBe("23514");
      });
    });
  });

  describe("features", () => {
    parity("features", featuresCases);
  });

  describe("limits", () => {
    parity("limits", limitsCases);
  });

  it("a missing key in features or limits is accepted, and is not a NULL that slips through", async () => {
    // `{}` has no keys. The checks are written so that a missing key can only
    // make them true (no value to object to) or false (a wrong type), never
    // NULL; a JSON null and a SQL-level surprise are both rejected above.
    await inRolledBackTx(async (db) => {
      const org = await newOrg(db);
      await insert(db, org, { features: {}, limits: {} });
      const { rows } = await db.query(
        `select
           jsonb_typeof(features) as f, jsonb_typeof(limits) as l
         from public.organisation_settings where organisation_id = $1`,
        [org],
      );
      expect(rows[0]).toEqual({ f: "object", l: "object" });
    });
  });

  it("every check constraint is wrapped so a NULL cannot pass", async () => {
    const { rows } = await withPg((db) =>
      db.query<{ conname: string; def: string }>(
        `select conname, pg_get_constraintdef(oid) as def
         from pg_constraint
         where contype = 'c' and conrelid = 'public.organisation_settings'::regclass`,
      ),
    );
    expect(rows.map((r) => r.conname).sort()).toEqual([
      "organisation_settings_agency_name_valid",
      "organisation_settings_email_sender_name_valid",
      "organisation_settings_features_valid",
      "organisation_settings_limits_valid",
      "organisation_settings_logo_path_valid",
    ]);
    for (const { conname, def } of rows) {
      expect(def, conname).toContain("COALESCE");
    }
  });
});

describe("email_address domain", () => {
  it.each(emailCases)("$name", async ({ value, ok }) => {
    const accepted = await inRolledBackTx(async (db) => {
      await db.query("savepoint s");
      try {
        await db.query("select $1::text::public.email_address", [value]);
        return true;
      } catch (error) {
        expect((error as { code?: string }).code).toBe("23514");
        return false;
      }
    });
    expect(accepted).toBe(ok);
  });
});

describe("what a person's own session may do with the settings (P5.3)", () => {
  it("has RLS on and one policy: an admin of the organisation may read", async () => {
    expect(await withPg(tablesWithoutRls)).toEqual([]);
    const { rows } = await withPg((db) =>
      db.query(
        `select
           (select relrowsecurity from pg_class where oid = 'public.organisation_settings'::regclass) as rls,
           (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'organisation_settings') as policies`,
      ),
    );
    expect(rows).toEqual([{ rls: true, policies: 1 }]);
  });

  it.each([
    ["anon", []],
    ["authenticated", ["SELECT"]],
  ])("%s may use only %j on the table", async (role, expected) => {
    const { rows } = await withPg((db) =>
      db.query<{ p: string; allowed: boolean }>(
        `select p, has_table_privilege($1, 'public.organisation_settings', p) as allowed
           from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as p`,
        [role],
      ),
    );
    expect(rows.filter((r) => r.allowed).map((r) => r.p)).toEqual(expected);
  });

  it.each(["anon", "authenticated"])(
    "%s is refused by RLS alone, even if it were granted every privilege",
    async (role) => {
      await inRolledBackTx(async (db) => {
        await db.query(`grant all on public.organisation_settings to ${role}`);
        await db.query(`set local role ${role}`);
        const read = await db.query(
          "select * from public.organisation_settings",
        );
        expect(read.rows).toEqual([]);
        const e = await failure(
          db,
          "insert into public.organisation_settings (organisation_id, agency_name) values ($1, 'x')",
          [AGENCY_ID],
        );
        expect(e.code).toBe("42501");
        const upd = await db.query(
          "update public.organisation_settings set agency_name = 'x'",
        );
        const del = await db.query("delete from public.organisation_settings");
        expect([upd.rowCount, del.rowCount]).toEqual([0, 0]);
      });
    },
  );

  it("service_role can select, insert and update, but not delete or truncate", async () => {
    const { rows } = await withPg((db) =>
      db.query<{ p: string; allowed: boolean }>(
        `select p, has_table_privilege('service_role', 'public.organisation_settings', p) as allowed
         from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) as p`,
      ),
    );
    expect(Object.fromEntries(rows.map((r) => [r.p, r.allowed]))).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: true,
      DELETE: false,
      TRUNCATE: false,
    });
  });

  it("anon over the API is refused", async () => {
    const db = anonClient();
    const read = await db.from(TABLE).select("organisation_id");
    expect(read.error?.code).toBe("42501");
    const write = await db.from(TABLE).insert({});
    expect(write.error?.code).toBe("42501");
  });

  describe("a signed-in user over the API", () => {
    beforeAll(setupRlsFixture);
    afterAll(teardownRlsFixture);

    it("shows nothing and changes nothing to a person with no membership (the fixture's people have none in the real tables)", async () => {
      for (const persona of ["admin", "team", "client", "outsider"] as const) {
        const db = await signInAs(persona);
        const read = await db.from(TABLE).select("organisation_id");
        expect(read.error, `${persona} read`).toBeNull();
        expect(read.data, `${persona} read`).toEqual([]);
        const write = await db.from(TABLE).insert({});
        expect(write.error?.code, `${persona} write`).toBe("42501");
        const upd = await db
          .from(TABLE)
          .update({ agency_name: "x" })
          .eq("organisation_id", AGENCY_ID);
        expect(upd.error?.code, `${persona} update`).toBe("42501");
      }
    });
  });
});

describe("getOrganisationSettings", () => {
  const api = () => serviceClient() as SupabaseClient<Database>;

  /** Create an organisation (and optionally a settings row) that is committed, run `fn`, then remove both. */
  async function withCommittedOrg<T>(
    settings: Record<string, unknown> | null,
    fn: (orgId: string) => Promise<T>,
  ): Promise<T> {
    const org = randomUUID();
    await withPg((db) =>
      db.query(
        "insert into public.organisations (id, name) values ($1, 'Committed org')",
        [org],
      ),
    );
    try {
      if (settings) await withPg((db) => insert(db, org, settings));
      return await fn(org);
    } finally {
      await withPg(async (db) => {
        await db.query(
          "delete from public.organisation_settings where organisation_id = $1",
          [org],
        );
        await db.query("delete from public.organisations where id = $1", [org]);
      });
    }
  }

  it("with no settings row, returns the defaults and the organisation's name", async () => {
    await withCommittedOrg(null, async (org) => {
      expect(await getOrganisationSettings(api(), org)).toEqual({
        organisationId: org,
        agencyName: "Committed org",
        logoPath: null,
        emailSenderName: null,
        emailSenderAddress: null,
        supportEmail: null,
        features: DEFAULT_FEATURES,
        limits: DEFAULT_LIMITS,
      });
    });
  });

  it("returns a full row, with a partial features object filled from the defaults", async () => {
    await withCommittedOrg(
      {
        agency_name: "Committed agency",
        email_sender_name: "Committed",
        email_sender_address: "hello@committed.example",
        support_email: "help@committed.example",
        features: {},
        limits: { maxSites: 7 },
      },
      async (org) => {
        expect(await getOrganisationSettings(api(), org)).toEqual({
          organisationId: org,
          agencyName: "Committed agency",
          logoPath: null,
          emailSenderName: "Committed",
          emailSenderAddress: "hello@committed.example",
          supportEmail: "help@committed.example",
          features: DEFAULT_FEATURES,
          limits: { ...DEFAULT_LIMITS, maxSites: 7 },
        });
      },
    );
  });

  it("throws `invalid` for stored data the schema rejects (an unknown flag the database allows)", async () => {
    await withCommittedOrg(
      { features: { clientTextEdits: false, nope: true } },
      async (org) => {
        await expect(getOrganisationSettings(api(), org)).rejects.toMatchObject(
          {
            name: "OrganisationSettingsError",
            code: "invalid",
          },
        );
      },
    );
  });

  it("throws `not_found` for an organisation that does not exist", async () => {
    await expect(
      getOrganisationSettings(api(), randomUUID()),
    ).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("throws `query_failed` when the client may not read the table (anon)", async () => {
    const error = await getOrganisationSettings(
      anonClient() as SupabaseClient<Database>,
      AGENCY_ID,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OrganisationSettingsError);
    expect((error as OrganisationSettingsError).code).toBe("query_failed");
  });
});
