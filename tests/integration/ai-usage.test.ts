import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AiLimits } from "@/crm/ai-limits";
import {
  finishAiCall,
  getUsageTotals,
  NO_USAGE,
  reserveAiCall,
  type ReserveInput,
} from "@/crm/ai-usage-repository";
import { RESERVED_TOKENS } from "@/crm/ai-limits";
import { DEFAULT_LIMITS } from "@/crm/organisation-settings";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, withPg } from "../helpers/supabase";
import { failure, inRolledBackTx } from "../helpers/transaction";

// P3.7: the usage table, its constraints and grants, the two functions, and
// the repository on top of them, against the real local database. Rows are
// committed (the repository goes over HTTP) and removed by `SiteFixtures`.

const fixtures = new SiteFixtures();
const db = serviceDb();

let orgA: string;
let orgB: string;
let companyA1: string;
let companyA2: string;
let companyB: string;
let siteA1: string;
let siteA2: string;
let siteB: string;
let author: string;

const spec1 = { schemaVersion: 1, meta: { version: 1 } };
const rawSite = (organisationId: string, companyId: string) =>
  fixtures.rawSite({
    organisationId,
    companyId,
    authorId: author,
    versions: [{ version: 1, spec: spec1 }],
  });

beforeAll(async () => {
  author = await fixtures.author();
  orgA = await fixtures.organisation();
  orgB = await fixtures.organisation();
  companyA1 = await fixtures.company(orgA);
  companyA2 = await fixtures.company(orgA);
  companyB = await fixtures.company(orgB);
  siteA1 = await rawSite(orgA, companyA1);
  siteA2 = await rawSite(orgA, companyA2);
  siteB = await rawSite(orgB, companyB);
});
afterAll(() => fixtures.cleanup());

// A moment inside a month that is not the current one, so no other test's rows
// (they use real or other fixed times) fall in the same windows.
const T = new Date("2031-03-14T10:00:00.000Z");
const minutes = (date: Date, n: number) =>
  new Date(date.getTime() + n * 60_000);
const days = (date: Date, n: number) => minutes(date, n * 24 * 60);

const BIG: AiLimits = {
  aiRequestsPerDay: 1_000_000,
  aiTokensPerMonth: 1_000_000,
  aiSiteRequestsPerHour: 1_000_000,
};

function input(over: Partial<ReserveInput> = {}): ReserveInput {
  return {
    organisationId: orgA,
    companyId: companyA1,
    siteId: siteA1,
    authorId: author,
    kind: "all",
    limits: BIG,
    now: T,
    ...over,
  };
}

/** Reserve (must be allowed) and finish with a given usage. */
async function used(
  over: Partial<ReserveInput>,
  usage = { inputTokens: 100, outputTokens: 50, calls: 1 },
) {
  const reservation = await reserveAiCall(db, input(over));
  if (!reservation.ok) throw new Error(`refused: ${reservation.reason}`);
  await finishAiCall(db, {
    id: reservation.id,
    usage,
    now: over.now ?? T,
  });
  return reservation.id;
}

const row = async (id: string) =>
  (
    await withPg((pg) =>
      pg.query("select * from public.ai_usage where id = $1", [id]),
    )
  ).rows[0];

describe("table shape", () => {
  it("has exactly these columns, and the ones that must be there are not null", async () => {
    const { rows } = await withPg((pg) =>
      pg.query<{ column_name: string; data_type: string; is_nullable: string }>(
        `select column_name, data_type, is_nullable from information_schema.columns
         where table_schema = 'public' and table_name = 'ai_usage' order by column_name`,
      ),
    );
    expect(
      Object.fromEntries(
        rows.map((r) => [
          r.column_name,
          `${r.data_type}${r.is_nullable === "NO" ? " not null" : ""}`,
        ]),
      ),
    ).toEqual({
      author_id: "uuid not null",
      calls: "integer not null",
      finished_at: "timestamp with time zone",
      id: "uuid not null",
      input_tokens: "integer not null",
      kind: "text not null",
      organisation_id: "uuid not null",
      output_tokens: "integer not null",
      company_id: "uuid not null",
      reserved_tokens: "integer not null",
      site_id: "uuid",
      started_at: "timestamp with time zone not null",
    });
  });

  it("holds no text a person or the AI wrote: no column can carry a prompt, an answer or generated text", async () => {
    const { rows } = await withPg((pg) =>
      pg.query<{ column_name: string }>(
        `select column_name from information_schema.columns
         where table_schema = 'public' and table_name = 'ai_usage'
           and data_type in ('text', 'json', 'jsonb', 'character varying')`,
      ),
    );
    // `kind` is one of three words (checked below); nothing else is text.
    expect(rows.map((r) => r.column_name)).toEqual(["kind"]);
  });

  it("has row-level security on and one policy (admin read, P5.3)", async () => {
    const { rows } = await withPg((pg) =>
      pg.query<{ relrowsecurity: boolean; policies: string }>(
        `select c.relrowsecurity,
                (select count(*) from pg_policy where polrelid = c.oid)::text as policies
         from pg_class c where c.oid = 'public.ai_usage'::regclass`,
      ),
    );
    expect(rows[0]).toEqual({ relrowsecurity: true, policies: "1" });
  });
});

describe("grants", () => {
  const privilege = async (role: string, what: string) =>
    (
      await withPg((pg) =>
        pg.query<{ ok: boolean }>(
          `select has_table_privilege($1, 'public.ai_usage', $2) as ok`,
          [role, what],
        ),
      )
    ).rows[0]!.ok;

  it("gives anon nothing and authenticated read only (an admin's, by policy: P5.3)", async () => {
    for (const what of ["select", "insert", "update", "delete", "truncate"]) {
      expect(await privilege("anon", what), `anon ${what}`).toBe(false);
      expect(
        await privilege("authenticated", what),
        `authenticated ${what}`,
      ).toBe(what === "select");
    }
  });

  it("lets service_role read, insert and finish a row, and never delete or rewrite one", async () => {
    expect(await privilege("service_role", "select")).toBe(true);
    expect(await privilege("service_role", "insert")).toBe(true);
    expect(await privilege("service_role", "delete")).toBe(false);
    expect(await privilege("service_role", "truncate")).toBe(false);
    // Update is column by column, and only the result of a request.
    expect(await privilege("service_role", "update")).toBe(false);
    const columns = await withPg((pg) =>
      pg.query<{ column_name: string; ok: boolean }>(
        `select column_name,
                has_column_privilege('service_role', 'public.ai_usage', column_name, 'update') as ok
         from information_schema.columns
         where table_schema = 'public' and table_name = 'ai_usage' order by column_name`,
      ),
    );
    expect(columns.rows.filter((c) => c.ok).map((c) => c.column_name)).toEqual([
      "calls",
      "finished_at",
      "input_tokens",
      "output_tokens",
      "site_id",
    ]);
  });

  it("makes both functions executable by service_role and by no other role, and not by PUBLIC", async () => {
    for (const signature of [
      "public.ai_usage_snapshot(uuid, timestamptz, timestamptz, timestamptz, timestamptz, uuid, uuid)",
      "public.ai_usage_totals(uuid, timestamptz, timestamptz)",
    ]) {
      const { rows } = await withPg((pg) =>
        pg.query<{ role: string; allowed: boolean }>(
          `select r as role, has_function_privilege(r, '${signature}', 'execute') as allowed
           from unnest(array['anon', 'authenticated', 'service_role']) as r`,
        ),
      );
      expect(Object.fromEntries(rows.map((r) => [r.role, r.allowed]))).toEqual({
        anon: false,
        authenticated: false,
        service_role: true,
      });
      const { rows: acl } = await withPg((pg) =>
        pg.query<{ grantee: string }>(
          `select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') as grantee
           from pg_proc p
           cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
           where p.oid = '${signature}'::regprocedure and a.privilege_type = 'EXECUTE'`,
        ),
      );
      expect(acl.map((r) => r.grantee).sort()).toEqual([
        "postgres",
        "service_role",
      ]);
    }
  });

  it("runs both functions with the caller's rights and a fixed search path", async () => {
    const { rows } = await withPg((pg) =>
      pg.query<{ proname: string; prosecdef: boolean; proconfig: string[] }>(
        `select proname, prosecdef, proconfig from pg_proc
         where pronamespace = 'public'::regnamespace and proname like 'ai_usage%'
           and proname <> 'ai_usage_guard_update'`,
      ),
    );
    expect(rows.map((r) => r.proname).sort()).toEqual([
      "ai_usage_snapshot",
      "ai_usage_totals",
    ]);
    for (const fn of rows) {
      expect(fn.prosecdef).toBe(false);
      expect(fn.proconfig).toContain('search_path=""');
    }
  });

  it("is refused over the API to the publishable key (anon): table and functions", async () => {
    const { apiUrl, publishableKey } = (
      await import("../helpers/supabase")
    ).supabaseConfig();
    const headers = {
      "Content-Type": "application/json",
      apikey: publishableKey,
    };
    const table = await fetch(`${apiUrl}/rest/v1/ai_usage?select=id`, {
      headers,
    });
    expect([401, 403]).toContain(table.status);
    const totals = await fetch(`${apiUrl}/rest/v1/rpc/ai_usage_totals`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        p_organisation_id: orgA,
        p_from: T.toISOString(),
        p_to: T.toISOString(),
      }),
    });
    expect(totals.status).toBe(401);
  });

  it("cannot be deleted from over the API, even with the secret key", async () => {
    const id = await used({ now: days(T, 4) });
    const { error } = await db.from("ai_usage").delete().eq("id", id);
    expect(error?.code).toBe("42501");
    expect(await row(id)).toBeDefined();
  });
});

describe("what the database refuses", () => {
  const base = (over: Record<string, unknown> = {}) => ({
    organisation_id: orgA,
    company_id: companyA1,
    site_id: siteA1,
    author_id: author,
    kind: "all",
    reserved_tokens: 1000,
    ...over,
  });
  const insertSql = (values: Record<string, unknown>) => {
    const keys = Object.keys(values);
    return {
      text: `insert into public.ai_usage (${keys.join(", ")}) values (${keys
        .map((_, i) => `$${i + 1}`)
        .join(", ")}) returning id`,
      params: Object.values(values),
    };
  };
  const attempt = (values: Record<string, unknown>) =>
    inRolledBackTx((pg) => {
      const { text, params } = insertSql(values);
      return failure(pg, text, params);
    });

  it("accepts a plain row, and a row with no site yet", async () => {
    await inRolledBackTx(async (pg) => {
      for (const values of [base(), base({ site_id: null })]) {
        const { text, params } = insertSql(values);
        const { rows } = await pg.query(text, params);
        expect(rows).toHaveLength(1);
      }
    });
  });

  it("refuses a company of another organisation (23503)", async () => {
    expect(
      (await attempt(base({ company_id: companyB, site_id: null }))).code,
    ).toBe("23503");
  });

  it("refuses a site of another organisation (23503)", async () => {
    expect(
      (await attempt(base({ site_id: siteB, company_id: companyA1 }))).code,
    ).toBe("23503");
    expect(
      (
        await attempt(
          base({
            organisation_id: orgB,
            company_id: companyB,
            site_id: siteA1,
          }),
        )
      ).code,
    ).toBe("23503");
  });

  it("refuses a site that belongs to another company of the same organisation (23503)", async () => {
    expect(
      (await attempt(base({ site_id: siteA2, company_id: companyA1 }))).code,
    ).toBe("23503");
  });

  it("refuses an author that is not a user, and an organisation that does not exist (23503)", async () => {
    expect((await attempt(base({ author_id: randomUUID() }))).code).toBe(
      "23503",
    );
    expect((await attempt(base({ organisation_id: randomUUID() }))).code).toBe(
      "23503",
    );
  });

  it.each([
    ["a kind that is not one of the three", { kind: "rewrite" }],
    ["a negative estimate", { reserved_tokens: -1 }],
    ["an estimate above the cap", { reserved_tokens: 1_000_001 }],
    ["negative input tokens", { input_tokens: -1, finished_at: "2031-01-01" }],
    [
      "input tokens above the cap",
      { input_tokens: 100_000_001, finished_at: "2031-01-01" },
    ],
    [
      "negative output tokens",
      { output_tokens: -1, finished_at: "2031-01-01" },
    ],
    ["more than 100 calls", { calls: 101, finished_at: "2031-01-01" }],
    ["tokens on a request that has not finished", { input_tokens: 5 }],
    ["calls on a request that has not finished", { calls: 1 }],
  ])("refuses %s (23514)", async (_name, over) => {
    expect((await attempt(base(over))).code).toBe("23514");
  });

  it("accepts the edges of every range", async () => {
    await inRolledBackTx(async (pg) => {
      const { text, params } = insertSql(
        base({
          reserved_tokens: 1_000_000,
          input_tokens: 100_000_000,
          output_tokens: 100_000_000,
          calls: 100,
          finished_at: "2031-01-01",
        }),
      );
      expect((await pg.query(text, params)).rows).toHaveLength(1);
    });
  });
});

describe("a row is finished once and then never changes (trigger)", () => {
  const seed = async (
    pg: import("pg").Client,
    siteId: string | null = siteA1,
  ) => {
    const { rows } = await pg.query<{ id: string }>(
      `insert into public.ai_usage
         (organisation_id, company_id, site_id, author_id, kind, reserved_tokens)
       values ($1, $2, $3, $4, 'all', 1000) returning id`,
      [orgA, companyA1, siteId, author],
    );
    return rows[0]!.id;
  };

  it("lets a running row be finished with its result", async () => {
    await inRolledBackTx(async (pg) => {
      const id = await seed(pg);
      await pg.query(
        `update public.ai_usage set finished_at = now(), input_tokens = 10, output_tokens = 5, calls = 1 where id = $1`,
        [id],
      );
      expect(
        (
          await pg.query("select calls from public.ai_usage where id = $1", [
            id,
          ])
        ).rows[0].calls,
      ).toBe(1);
    });
  });

  it("refuses to change a finished row (23001), even for the table owner", async () => {
    await inRolledBackTx(async (pg) => {
      const id = await seed(pg);
      await pg.query(
        `update public.ai_usage set finished_at = now() where id = $1`,
        [id],
      );
      expect(
        (
          await failure(
            pg,
            `update public.ai_usage set input_tokens = 1 where id = $1`,
            [id],
          )
        ).code,
      ).toBe("23001");
    });
  });

  it("refuses an update that does not finish the row, and one that changes who, where, when or what kind", async () => {
    await inRolledBackTx(async (pg) => {
      const id = await seed(pg);
      for (const set of [
        "input_tokens = 0",
        "finished_at = now(), kind = 'create'",
        "finished_at = now(), reserved_tokens = 0",
        "finished_at = now(), started_at = now() - interval '2 days'",
        "finished_at = now(), company_id = '" + companyA2 + "'",
        "finished_at = now(), organisation_id = '" + orgB + "'",
        "finished_at = now(), author_id = '" + randomUUID() + "'",
        "finished_at = now(), site_id = '" + siteA2 + "'",
        "finished_at = now(), site_id = null",
      ]) {
        const error = await failure(
          pg,
          `update public.ai_usage set ${set} where id = $1`,
          [id],
        );
        expect(["23001", "23503"], set).toContain(error.code);
      }
    });
  });

  it("lets a first write learn its site once, and only a site of its own company", async () => {
    await inRolledBackTx(async (pg) => {
      const id = await seed(pg, null);
      // A site of another company of the same organisation: the foreign key refuses.
      expect(
        (
          await failure(
            pg,
            `update public.ai_usage set finished_at = now(), site_id = $2 where id = $1`,
            [id, siteA2],
          )
        ).code,
      ).toBe("23503");
      await pg.query(
        `update public.ai_usage set finished_at = now(), site_id = $2 where id = $1`,
        [id, siteA1],
      );
      expect(
        (
          await pg.query("select site_id from public.ai_usage where id = $1", [
            id,
          ])
        ).rows[0].site_id,
      ).toBe(siteA1);
    });
  });
});

describe("reserveAiCall and finishAiCall", () => {
  it("writes a running row with the estimate, then the real numbers when it finishes", async () => {
    const at = days(T, 1);
    const reservation = await reserveAiCall(
      db,
      input({ now: at, kind: "section" }),
    );
    if (!reservation.ok) throw new Error("refused");
    expect(await row(reservation.id)).toMatchObject({
      organisation_id: orgA,
      company_id: companyA1,
      site_id: siteA1,
      author_id: author,
      kind: "section",
      reserved_tokens: RESERVED_TOKENS.section,
      finished_at: null,
      input_tokens: 0,
      output_tokens: 0,
      calls: 0,
    });
    expect((await row(reservation.id)).started_at.toISOString()).toBe(
      at.toISOString(),
    );

    await finishAiCall(db, {
      id: reservation.id,
      usage: { inputTokens: 310, outputTokens: 64, calls: 1 },
      now: minutes(at, 1),
    });
    expect(await row(reservation.id)).toMatchObject({
      input_tokens: 310,
      output_tokens: 64,
      calls: 1,
    });
    // Finishing twice is refused, and the numbers stay.
    await expect(
      finishAiCall(db, { id: reservation.id, usage: NO_USAGE, now: at }),
    ).rejects.toMatchObject({ code: "query_failed" });
    expect((await row(reservation.id)).input_tokens).toBe(310);
  });

  it("records the site of a first write when it is finished", async () => {
    const reservation = await reserveAiCall(
      db,
      input({ siteId: undefined, kind: "create", now: days(T, 2) }),
    );
    if (!reservation.ok) throw new Error("refused");
    expect((await row(reservation.id)).site_id).toBeNull();
    await finishAiCall(db, {
      id: reservation.id,
      usage: { inputTokens: 1, outputTokens: 1, calls: 1 },
      siteId: siteA1,
      now: days(T, 2),
    });
    expect((await row(reservation.id)).site_id).toBe(siteA1);
  });

  it("says not_found for a company or a site that is not in the organisation, and writes nothing", async () => {
    for (const over of [
      { companyId: companyB, siteId: undefined },
      { siteId: siteB },
      { siteId: siteA2 },
      { authorId: randomUUID() },
    ]) {
      await expect(
        reserveAiCall(db, input({ ...over, now: days(T, 3) })),
      ).rejects.toMatchObject({ name: "UsageError", code: "not_found" });
    }
    const { rows } = await withPg((pg) =>
      pg.query("select id from public.ai_usage where started_at = $1", [
        days(T, 3),
      ]),
    );
    expect(rows).toEqual([]);
  });
});

/**
 * The windows count everything from their start onwards (a request stamped a
 * moment ahead by another server's clock still counts: the safe side), so the
 * tests below move forward in time and give each test months of its own.
 * 2032 is after every moment used above.
 */
let monthCounter = 0;
function freshMonth(months = 1): Date {
  const at = new Date(Date.UTC(2032, monthCounter, 10, 12, 0, 0));
  monthCounter += months;
  return at;
}

describe("the limits, counted from the real table", () => {
  const limits = (over: Partial<AiLimits>): AiLimits => ({ ...BIG, ...over });

  it("allows up to the daily limit and refuses at it, with the limit counted over the whole organisation (two companies, two sites)", async () => {
    const now = freshMonth();
    const cap = limits({ aiRequestsPerDay: 3 });
    await used({ now, limits: cap });
    await used({
      now: minutes(now, 20),
      limits: cap,
      companyId: companyA2,
      siteId: siteA2,
    });
    // A first write: no site yet, another company.
    await used({
      now: minutes(now, 40),
      limits: cap,
      siteId: undefined,
      companyId: companyA2,
    });
    const at = minutes(now, 60);
    expect(await reserveAiCall(db, input({ now: at, limits: cap }))).toEqual({
      ok: false,
      reason: "day",
    });
    // One more is allowed under a limit of 4.
    expect(
      (
        await reserveAiCall(
          db,
          input({ now: at, limits: limits({ aiRequestsPerDay: 4 }) }),
        )
      ).ok,
    ).toBe(true);
  });

  it("does not count another organisation", async () => {
    const now = freshMonth();
    const cap = limits({ aiRequestsPerDay: 1 });
    await used({
      now,
      limits: cap,
      organisationId: orgB,
      companyId: companyB,
      siteId: siteB,
    });
    expect(
      (await reserveAiCall(db, input({ now: minutes(now, 1), limits: cap })))
        .ok,
    ).toBe(true);
  });

  it("starts a new day at midnight UTC, to the millisecond", async () => {
    const f = freshMonth();
    const midnight = new Date(
      Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 11),
    );
    const before = new Date(midnight.getTime() - 1);
    const cap = limits({ aiRequestsPerDay: 1 });
    await used({ now: before, limits: cap });
    // One millisecond before midnight it is still that day: at the limit.
    expect(
      await reserveAiCall(db, input({ now: before, limits: cap })),
    ).toMatchObject({ ok: false, reason: "day" });
    // At midnight it is a new day: nothing counted.
    expect(
      (await reserveAiCall(db, input({ now: midnight, limits: cap }))).ok,
    ).toBe(true);
  });

  it("counts tokens over the month, from what finished requests used, and starts again with the next month", async () => {
    const f = freshMonth(2);
    // 1,248 tokens, as one whole-site request in the fixtures.
    await used({ now: f }, { inputTokens: 812, outputTokens: 436, calls: 1 });
    const later = minutes(f, 60);
    // Exactly at the limit: refused. One above the usage: allowed.
    expect(
      await reserveAiCall(
        db,
        input({ now: later, limits: limits({ aiTokensPerMonth: 1248 }) }),
      ),
    ).toMatchObject({ ok: false, reason: "month" });
    expect(
      (
        await reserveAiCall(
          db,
          input({
            now: later,
            siteId: siteA2,
            companyId: companyA2,
            limits: limits({ aiTokensPerMonth: 1249 }),
          }),
        )
      ).ok,
    ).toBe(true);
    // The last millisecond of the month is still the month; the first of the next is not.
    const lastMs = new Date(
      Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 1) - 1,
    );
    const firstMs = new Date(lastMs.getTime() + 1);
    const tight = limits({ aiTokensPerMonth: 1248 });
    expect(
      await reserveAiCall(
        db,
        input({
          now: lastMs,
          limits: tight,
          siteId: siteA2,
          companyId: companyA2,
        }),
      ),
    ).toMatchObject({ ok: false, reason: "month" });
    expect(
      (await reserveAiCall(db, input({ now: firstMs, limits: tight }))).ok,
    ).toBe(true);
  });

  it("counts a failed call's tokens (billed), and a request that made no call counts for nothing", async () => {
    const now = freshMonth();
    await used({ now }, { inputTokens: 500, outputTokens: 0, calls: 3 });
    await used({ now: minutes(now, 20) }, NO_USAGE);
    const at = minutes(now, 40);
    // One request counted (the one with calls), 500 tokens used.
    expect(
      await reserveAiCall(
        db,
        input({ now: at, limits: limits({ aiTokensPerMonth: 500 }) }),
      ),
    ).toMatchObject({ ok: false, reason: "month" });
    expect(
      await reserveAiCall(
        db,
        input({ now: at, limits: limits({ aiRequestsPerDay: 1 }) }),
      ),
    ).toMatchObject({ ok: false, reason: "day" });
    expect(
      (
        await reserveAiCall(
          db,
          input({ now: at, limits: limits({ aiRequestsPerDay: 2 }) }),
        )
      ).ok,
    ).toBe(true);
  });

  it("limits one site over a rolling hour, and not another site", async () => {
    const now = freshMonth();
    const cap = limits({ aiSiteRequestsPerHour: 2 });
    await used({ now: minutes(now, -59), limits: cap });
    await used({ now: minutes(now, -30), limits: cap });
    expect(await reserveAiCall(db, input({ now, limits: cap }))).toMatchObject({
      ok: false,
      reason: "site_hour",
    });
    // Another site of the same organisation is not held back.
    expect(
      (
        await reserveAiCall(
          db,
          input({ now, limits: cap, siteId: siteA2, companyId: companyA2 }),
        )
      ).ok,
    ).toBe(true);
  });

  it("lets the hour pass: a request 60 minutes old still counts, one a millisecond older does not", async () => {
    const now = freshMonth();
    const cap = limits({ aiSiteRequestsPerHour: 1 });
    await used({ now: new Date(now.getTime() - 3_600_000), limits: cap });
    expect(await reserveAiCall(db, input({ now, limits: cap }))).toMatchObject({
      ok: false,
      reason: "site_hour",
    });
    expect(
      (
        await reserveAiCall(
          db,
          input({ now: new Date(now.getTime() + 1), limits: cap }),
        )
      ).ok,
    ).toBe(true);
  });

  it("refuses a second request for a site while one is running, and lets it through when the first has finished", async () => {
    const now = freshMonth();
    const first = await reserveAiCall(db, input({ now }));
    if (!first.ok) throw new Error("refused");
    expect(
      await reserveAiCall(db, input({ now: minutes(now, 1) })),
    ).toMatchObject({ ok: false, reason: "busy" });
    // Another site is not blocked.
    expect(
      (
        await reserveAiCall(
          db,
          input({ now: minutes(now, 1), siteId: siteA2, companyId: companyA2 }),
        )
      ).ok,
    ).toBe(true);
    await finishAiCall(db, {
      id: first.id,
      usage: { inputTokens: 1, outputTokens: 1, calls: 1 },
      now: minutes(now, 2),
    });
    expect((await reserveAiCall(db, input({ now: minutes(now, 3) }))).ok).toBe(
      true,
    );
  });

  it("stops waiting for a request that must have died (ten minutes), but keeps counting its estimate", async () => {
    const now = freshMonth();
    const first = await reserveAiCall(db, input({ now }));
    if (!first.ok) throw new Error("refused");
    // 10 minutes to the millisecond is still "running"; a millisecond more is not.
    expect(
      await reserveAiCall(db, input({ now: minutes(now, 10) })),
    ).toMatchObject({ ok: false, reason: "busy" });
    const later = new Date(minutes(now, 10).getTime() + 1);
    expect((await reserveAiCall(db, input({ now: later }))).ok).toBe(true);
    // The dead request's estimate is still in the month: with a limit equal to
    // it, the next request (on another site) is refused.
    expect(
      await reserveAiCall(
        db,
        input({
          now: later,
          siteId: siteA2,
          companyId: companyA2,
          limits: limits({ aiTokensPerMonth: RESERVED_TOKENS.all }),
        }),
      ),
    ).toMatchObject({ ok: false, reason: "month" });
  });

  it("counts a running request's estimate toward the month, so many at once cannot run past it", async () => {
    const now = freshMonth();
    const cap = limits({ aiTokensPerMonth: RESERVED_TOKENS.section * 2 });
    const a = await reserveAiCall(
      db,
      input({ now, limits: cap, kind: "section" }),
    );
    const b = await reserveAiCall(
      db,
      input({
        now,
        limits: cap,
        kind: "section",
        siteId: siteA2,
        companyId: companyA2,
      }),
    );
    const c = await reserveAiCall(
      db,
      input({ now, limits: cap, kind: "section", siteId: undefined }),
    );
    expect([a.ok, b.ok, c.ok]).toEqual([true, true, false]);
  });

  it("never lets two requests that start together both pass a limit of one", async () => {
    for (let round = 0; round < 3; round++) {
      const now = freshMonth();
      const cap = limits({ aiRequestsPerDay: 1 });
      const results = await Promise.all(
        [siteA1, siteA2, undefined, undefined, undefined].map((siteId) =>
          reserveAiCall(
            db,
            input({
              now,
              limits: cap,
              siteId,
              ...(siteId === siteA2 ? { companyId: companyA2 } : {}),
            }),
          ),
        ),
      );
      // Safe: at most one passes. A tie may refuse everyone (each saw the
      // others), and nothing is left counting: the person tries again.
      const passed = results.filter((r) => r.ok);
      expect(passed.length).toBeLessThanOrEqual(1);
      for (const r of results) if (!r.ok) expect(r.reason).toBe("day");
      const { rows } = await withPg((pg) =>
        pg.query<{ n: string }>(
          `select count(*)::text as n from public.ai_usage
           where organisation_id = $1 and started_at = $2 and (finished_at is null or calls > 0)`,
          [orgA, now],
        ),
      );
      expect(Number(rows[0]!.n)).toBe(passed.length);
    }
  });
});

describe("getUsageTotals", () => {
  it("sums per company and for the organisation over [from, to), and leaves out other organisations, other periods and cancelled requests", async () => {
    const f = freshMonth(2);
    const from = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1));
    const to = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 1));
    // Before the period: one millisecond before.
    await used({ now: new Date(from.getTime() - 1) });
    // In the period.
    await used({ now: from }, { inputTokens: 100, outputTokens: 40, calls: 2 });
    await used(
      { now: minutes(from, 20) },
      { inputTokens: 10, outputTokens: 4, calls: 1 },
    );
    await used(
      { now: minutes(from, 40), companyId: companyA2, siteId: siteA2 },
      { inputTokens: 1, outputTokens: 2, calls: 1 },
    );
    // A running request that never reported.
    const dead = await reserveAiCall(
      db,
      input({ now: minutes(from, 60), siteId: siteA2, companyId: companyA2 }),
    );
    expect(dead.ok).toBe(true);
    // Cancelled: no calls.
    await used({ now: minutes(from, 80) }, NO_USAGE);
    // Another organisation.
    await used(
      {
        now: minutes(from, 100),
        organisationId: orgB,
        companyId: companyB,
        siteId: siteB,
      },
      { inputTokens: 9999, outputTokens: 9999, calls: 9 },
    );
    // Exactly at the end of the period: not in it.
    await used({ now: to });

    const summary = await getUsageTotals(db, {
      organisationId: orgA,
      from,
      to,
    });
    expect(summary.companies[companyA1]).toEqual({
      requests: 2,
      calls: 3,
      inputTokens: 110,
      outputTokens: 44,
      unfinished: 0,
    });
    expect(summary.companies[companyA2]).toEqual({
      requests: 2,
      calls: 1,
      inputTokens: 1,
      outputTokens: 2,
      unfinished: 1,
    });
    expect(summary.organisation).toEqual({
      requests: 4,
      calls: 4,
      inputTokens: 111,
      outputTokens: 46,
      unfinished: 1,
    });
    expect(summary.companies[companyB]).toBeUndefined();
    // The organisation's total is the sum of its companies.
    const sum = (key: "requests" | "calls" | "inputTokens" | "outputTokens") =>
      Object.values(summary.companies).reduce((n, p) => n + p[key], 0);
    expect(sum("requests")).toBe(summary.organisation.requests);
    expect(sum("inputTokens")).toBe(summary.organisation.inputTokens);

    // The other organisation sees only its own.
    const other = await getUsageTotals(db, { organisationId: orgB, from, to });
    expect(other.organisation).toMatchObject({
      requests: 1,
      inputTokens: 9999,
    });
  });

  it("gives zeros for an organisation with nothing in the period", async () => {
    expect(
      await getUsageTotals(db, {
        organisationId: orgA,
        from: new Date("2040-01-01T00:00:00.000Z"),
        to: new Date("2040-02-01T00:00:00.000Z"),
      }),
    ).toEqual({
      organisation: {
        requests: 0,
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        unfinished: 0,
      },
      companies: {},
    });
  });
});

describe("the limits' defaults", () => {
  it("are in step: the column default of organisation_settings holds the three AI limits of DEFAULT_LIMITS", async () => {
    const { rows } = await withPg((pg) =>
      pg.query<{ limits: Record<string, number> }>(
        `select limits from public.organisation_settings where organisation_id = '00000000-0000-4000-8000-000000000001'`,
      ),
    );
    expect(rows[0]!.limits).toEqual(DEFAULT_LIMITS);
  });
});
