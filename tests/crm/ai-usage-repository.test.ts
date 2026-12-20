import { describe, expect, it } from "vitest";
import {
  finishAiCall,
  getUsageTotals,
  NO_USAGE,
  reserveAiCall,
  UsageError,
  type ReserveInput,
} from "@/crm/ai-usage-repository";
import { RESERVED_TOKENS } from "@/crm/ai-limits";
import { DEFAULT_LIMITS } from "@/crm/organisation-settings";
import { argsOf, fakeSupabase } from "../helpers/fake-supabase";

// P3.7: the usage repository with a scripted database, so the order of the
// queries and the way errors are mapped are tested without one. What the
// database itself enforces is tested in tests/integration/ai-usage.test.ts.

const ORG = "00000000-0000-4000-8000-000000000001";
const COMPANY = "00000000-0000-4000-8000-0000000000aa";
const SITE = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";
const USER = "00000000-0000-4000-8000-0000000000bb";
const ROW = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-11-27T10:15:30.000Z");

const input = (changes: Partial<ReserveInput> = {}): ReserveInput => ({
  organisationId: ORG,
  companyId: COMPANY,
  siteId: SITE,
  authorId: USER,
  kind: "all",
  limits: DEFAULT_LIMITS,
  now: NOW,
  ...changes,
});

const snap = (
  changes: Partial<{
    day_requests: number;
    month_tokens: number;
    site_hour_requests: number;
    site_in_flight: number;
  }> = {},
) => ({
  data: [
    {
      day_requests: 0,
      month_tokens: 0,
      site_hour_requests: 0,
      site_in_flight: 0,
      ...changes,
    },
  ],
  error: null,
});
const ok = (data: unknown = null) => ({ data, error: null });
const fail = (message: string, code?: string) => ({
  data: null,
  error: { message, ...(code ? { code } : {}) },
});

describe("reserveAiCall", () => {
  it("reads the totals, writes its row, reads again, and hands the row back", async () => {
    const fake = fakeSupabase({
      "rpc:ai_usage_snapshot": [snap(), snap()],
      ai_usage: [ok({ id: ROW })],
    });
    expect(await reserveAiCall(fake.db, input())).toEqual({
      ok: true,
      id: ROW,
    });
    expect(fake.unused()).toEqual([]);

    // The first read has no row of its own to leave out; the second excludes it.
    const [first, insert, second] = fake.calls;
    expect(argsOf(first!, "rpc")[0]).toMatchObject({
      p_organisation_id: ORG,
      p_site_id: SITE,
      p_day_start: "2026-11-27T00:00:00.000Z",
      p_month_start: "2026-11-01T00:00:00.000Z",
      p_hour_start: "2026-11-27T09:15:30.000Z",
      p_stale_before: "2026-11-27T10:05:30.000Z",
    });
    expect(argsOf(first!, "rpc")[0]).not.toHaveProperty("p_exclude_id", ROW);
    expect(argsOf(second!, "rpc")[0]).toMatchObject({ p_exclude_id: ROW });

    // What is written: who, where, when, and the estimate. Nothing else.
    expect(argsOf(insert!, "insert")[0]).toEqual({
      organisation_id: ORG,
      company_id: COMPANY,
      site_id: SITE,
      author_id: USER,
      kind: "all",
      started_at: NOW.toISOString(),
      reserved_tokens: RESERVED_TOKENS.all,
    });
  });

  it("writes nothing at all when a limit is already reached, so pressing 'try again' does not grow the table", async () => {
    for (const [used, reason] of [
      [{ month_tokens: 500_000 }, "month"],
      [{ day_requests: 100 }, "day"],
      [{ site_hour_requests: 10 }, "site_hour"],
      [{ site_in_flight: 1 }, "busy"],
    ] as const) {
      const fake = fakeSupabase({ "rpc:ai_usage_snapshot": [snap(used)] });
      expect(await reserveAiCall(fake.db, input())).toEqual({
        ok: false,
        reason,
      });
      expect(fake.calls.map((c) => c.target)).toEqual([
        "rpc:ai_usage_snapshot",
      ]);
    }
  });

  it("gives its row back (finished with no calls) when it loses a race to a limit", async () => {
    const fake = fakeSupabase({
      // Clear at first; by the second read another request's row is there.
      "rpc:ai_usage_snapshot": [snap(), snap({ day_requests: 100 })],
      ai_usage: [ok({ id: ROW }), ok()],
    });
    expect(await reserveAiCall(fake.db, input())).toEqual({
      ok: false,
      reason: "day",
    });
    const cancel = fake.calls[3]!;
    expect(argsOf(cancel, "update")[0]).toMatchObject({
      input_tokens: 0,
      output_tokens: 0,
      calls: 0,
    });
    expect(argsOf(cancel, "eq")).toEqual(["id", ROW]);
  });

  it("still says the limit was reached when giving the row back fails (the row keeps its estimate: the safe side)", async () => {
    const fake = fakeSupabase({
      "rpc:ai_usage_snapshot": [snap(), snap({ site_in_flight: 1 })],
      ai_usage: [ok({ id: ROW }), fail("connection lost")],
    });
    expect(await reserveAiCall(fake.db, input())).toEqual({
      ok: false,
      reason: "busy",
    });
  });

  it("does not send a site it does not know yet, and asks for a first write's row without one", async () => {
    const fake = fakeSupabase({
      "rpc:ai_usage_snapshot": [snap(), snap()],
      ai_usage: [ok({ id: ROW })],
    });
    const { siteId: _unknown, ...first } = input({ kind: "create" });
    void _unknown;
    await reserveAiCall(fake.db, first);
    expect(argsOf(fake.calls[0]!, "rpc")[0]).toHaveProperty(
      "p_site_id",
      undefined,
    );
    expect(argsOf(fake.calls[1]!, "insert")[0]).toMatchObject({
      site_id: null,
      kind: "create",
      reserved_tokens: RESERVED_TOKENS.create,
    });
  });

  it("says a company, site or author that is not in the organisation is not found", async () => {
    const fake = fakeSupabase({
      "rpc:ai_usage_snapshot": [snap()],
      ai_usage: [fail("violates foreign key constraint", "23503")],
    });
    await expect(reserveAiCall(fake.db, input())).rejects.toMatchObject({
      name: "UsageError",
      code: "not_found",
    });
  });

  it("says query_failed when a read or the write fails or answers nothing", async () => {
    const reads = fakeSupabase({
      "rpc:ai_usage_snapshot": [fail("timeout")],
    });
    await expect(reserveAiCall(reads.db, input())).rejects.toMatchObject({
      code: "query_failed",
    });
    const empty = fakeSupabase({
      "rpc:ai_usage_snapshot": [{ data: [], error: null }],
    });
    await expect(reserveAiCall(empty.db, input())).rejects.toBeInstanceOf(
      UsageError,
    );
    const write = fakeSupabase({
      "rpc:ai_usage_snapshot": [snap()],
      ai_usage: [fail("read-only transaction", "25006")],
    });
    await expect(reserveAiCall(write.db, input())).rejects.toMatchObject({
      code: "query_failed",
    });
  });

  it("reads numbers the database sends as strings or bigints", async () => {
    const fake = fakeSupabase({
      "rpc:ai_usage_snapshot": [
        { data: [{ ...snap().data[0], day_requests: "100" }], error: null },
      ],
    });
    expect(await reserveAiCall(fake.db, input())).toEqual({
      ok: false,
      reason: "day",
    });
  });
});

describe("finishAiCall", () => {
  const finishCall = async (
    usage: Parameters<typeof finishAiCall>[1]["usage"],
  ) => {
    const fake = fakeSupabase({ ai_usage: [ok()] });
    await finishAiCall(fake.db, { id: ROW, usage, now: NOW });
    return fake.calls[0]!;
  };

  it("records the tokens and the calls of the request, and when it ended", async () => {
    const call = await finishCall({
      inputTokens: 812,
      outputTokens: 436,
      calls: 2,
    });
    expect(argsOf(call, "update")[0]).toEqual({
      finished_at: NOW.toISOString(),
      input_tokens: 812,
      output_tokens: 436,
      calls: 2,
    });
    expect(argsOf(call, "eq")).toEqual(["id", ROW]);
  });

  it("records a request that never reached the AI as no calls", async () => {
    const call = await finishCall(NO_USAGE);
    expect(argsOf(call, "update")[0]).toMatchObject({ calls: 0 });
  });

  it("sets the site of a first write once it is known, and only then", async () => {
    const fake = fakeSupabase({ ai_usage: [ok(), ok()] });
    await finishAiCall(fake.db, {
      id: ROW,
      usage: NO_USAGE,
      siteId: SITE,
      now: NOW,
    });
    await finishAiCall(fake.db, { id: ROW, usage: NO_USAGE, now: NOW });
    expect(argsOf(fake.calls[0]!, "update")[0]).toHaveProperty("site_id", SITE);
    expect(argsOf(fake.calls[1]!, "update")[0]).not.toHaveProperty("site_id");
  });

  it("keeps a number the database would refuse inside its range instead of losing the whole record", async () => {
    const call = await finishCall({
      inputTokens: 1e12,
      outputTokens: -5,
      calls: Number.NaN,
    });
    expect(argsOf(call, "update")[0]).toMatchObject({
      input_tokens: 100_000_000,
      output_tokens: 0,
      calls: 0,
    });
    const fractional = await finishCall({
      inputTokens: 10.9,
      outputTokens: 1,
      calls: 1000,
    });
    expect(argsOf(fractional, "update")[0]).toMatchObject({
      input_tokens: 10,
      calls: 100,
    });
  });

  it("says query_failed when the write fails, so the caller can log it", async () => {
    const fake = fakeSupabase({ ai_usage: [fail("boom")] });
    await expect(
      finishAiCall(fake.db, { id: ROW, usage: NO_USAGE, now: NOW }),
    ).rejects.toMatchObject({ name: "UsageError", code: "query_failed" });
  });
});

describe("getUsageTotals", () => {
  const range = {
    organisationId: ORG,
    from: NOW,
    to: new Date(NOW.getTime() + 1),
  };

  it("splits the organisation row (no company) from the company rows", async () => {
    const other = "00000000-0000-4000-8000-0000000000cc";
    const fake = fakeSupabase({
      "rpc:ai_usage_totals": [
        ok([
          {
            company_id: COMPANY,
            requests: "3",
            calls: 4,
            input_tokens: 1000,
            output_tokens: 500,
            unfinished: 1,
          },
          {
            company_id: other,
            requests: 1,
            calls: 1,
            input_tokens: 10,
            output_tokens: 5,
            unfinished: 0,
          },
          {
            company_id: null,
            requests: 4,
            calls: 5,
            input_tokens: 1010,
            output_tokens: 505,
            unfinished: 1,
          },
        ]),
      ],
    });
    const summary = await getUsageTotals(fake.db, range);
    expect(summary.organisation).toEqual({
      requests: 4,
      calls: 5,
      inputTokens: 1010,
      outputTokens: 505,
      unfinished: 1,
    });
    expect(summary.companies[COMPANY]).toEqual({
      requests: 3,
      calls: 4,
      inputTokens: 1000,
      outputTokens: 500,
      unfinished: 1,
    });
    expect(Object.keys(summary.companies)).toHaveLength(2);
    expect(argsOf(fake.calls[0]!, "rpc")[0]).toEqual({
      p_organisation_id: ORG,
      p_from: range.from.toISOString(),
      p_to: range.to.toISOString(),
    });
  });

  it("gives zeros for the organisation when the database sends nothing, and says query_failed on an error", async () => {
    const empty = fakeSupabase({ "rpc:ai_usage_totals": [ok([])] });
    expect(await getUsageTotals(empty.db, range)).toEqual({
      organisation: {
        requests: 0,
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        unfinished: 0,
      },
      companies: {},
    });
    const broken = fakeSupabase({ "rpc:ai_usage_totals": [fail("down")] });
    await expect(getUsageTotals(broken.db, range)).rejects.toMatchObject({
      code: "query_failed",
    });
  });
});
