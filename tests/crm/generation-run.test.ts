import { FAILURE } from "@/crm/generation/strings";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiGenerationError } from "@/ai";
import { resolveGenerationActor } from "@/crm/generation/actor";
import { generateSiteAction } from "@/crm/generation/actions";
import {
  GenerationFailure,
  outcomeFor,
  siteIsWritten,
  siteView,
} from "@/crm/generation/outcome";
import { runGeneration } from "@/crm/generation/run";
import { SiteRepositoryError } from "@/crm/sites";
import { UsageError } from "@/crm/ai-usage-repository";
import type { Database } from "@/types/database.types";
import { createMockClaude } from "../mocks/claude";
import { bakery } from "../ai/helpers";
import { siteSpecSchema } from "@/spec";
import { validSpec } from "../spec/helpers";
import { fakeSupabase } from "../helpers/fake-supabase";

// Nobody is signed in (P5.1): the session has no person. `next/headers` and
// `connection()` only work inside a request, so the session module is the fake.
vi.mock("@/crm/auth/session", () => ({
  getSignedInUser: async () => null,
  createSessionClient: async () => null,
}));

// Who may start writing (P5.10) is checked against the database; these tests
// use a fake one, so the answer is the test's to give. The real check is
// tested against the real database in tests/integration/generation.test.ts.
const permission = vi.hoisted(() => ({ may: vi.fn(async () => true) }));
vi.mock("@/crm/generation/permission", () => ({
  mayStartWriting: permission.may,
}));

const spec = () => siteSpecSchema.parse(validSpec());

// P3.6: the checks that run BEFORE the database or the AI is touched, and how
// every kind of error becomes an outcome the browser can show. The steps that
// save are tested against the real local database in
// tests/integration/generation.test.ts.

/** A database that fails the test if anything uses it. */
const untouchedDb = new Proxy(
  {},
  {
    get() {
      throw new Error("The database was used");
    },
  },
) as SupabaseClient<Database>;

const actor = {
  db: untouchedDb,
  organisationId: "00000000-0000-4000-8000-000000000001",
  companyId: "00000000-0000-4000-8000-0000000000aa",
  authorId: "00000000-0000-4000-8000-0000000000bb",
};
const SITE_ID = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";

afterEach(() => {
  vi.restoreAllMocks();
  permission.may.mockReset();
  permission.may.mockImplementation(async () => true);
});

describe("runGeneration: who may write (P5.10)", () => {
  it("refuses a first write by someone who may not start writing, before any limit, answer or AI call", async () => {
    permission.may.mockImplementation(async () => false);
    const claude = createMockClaude([]);
    const out = await runGeneration(
      { actor, ai: { client: claude } },
      { kind: "create", answers: bakery() },
    );
    expect(out).toEqual({ ok: false, code: "not_allowed" });
    expect(claude.calls).toHaveLength(0);
    // Asked about this person, on this organisation's company. (The argument
    // list is read by index: comparing the database stand-in would use it.)
    const calls = permission.may.mock.calls as unknown as [unknown, unknown][];
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toEqual({
      organisationId: actor.organisationId,
      companyId: actor.companyId,
      userId: actor.authorId,
    });
  });
});

describe("runGeneration: refused before anything is spent", () => {
  it("says the request is invalid for anything that is not one of the three requests", async () => {
    const claude = createMockClaude([]);
    const bad: unknown[] = [
      null,
      "create",
      {},
      { kind: "delete", siteId: SITE_ID },
      { kind: "all", siteId: "not-a-uuid", baseVersion: 1 },
      { kind: "all", siteId: SITE_ID, baseVersion: 0 },
      { kind: "all", siteId: SITE_ID, baseVersion: 1.5 },
      { kind: "all", siteId: SITE_ID },
      // The organisation, company and author are never the browser's to choose.
      {
        kind: "all",
        siteId: SITE_ID,
        baseVersion: 1,
        organisationId: actor.organisationId,
      },
      { kind: "section", siteId: SITE_ID, baseVersion: 1, sectionId: "" },
      { kind: "create", answers: { business: { name: "x" } } },
      { kind: "create", answers: bakery(), companyId: actor.companyId },
    ];
    for (const request of bad) {
      expect(
        await runGeneration({ actor, ai: { client: claude } }, request),
      ).toEqual({ ok: false, code: "invalid_request" });
    }
    expect(claude.calls).toHaveLength(0);
  });

  it("says nobody is signed in when there is no actor, and does not look at the key first", async () => {
    const claude = createMockClaude([]);
    const request = { kind: "create", answers: bakery() };
    expect(
      await runGeneration({ actor: null, ai: { client: claude } }, request),
    ).toEqual({ ok: false, code: "not_signed_in" });
    expect(await runGeneration({ actor: null, ai: null }, request)).toEqual({
      ok: false,
      code: "not_signed_in",
    });
    expect(claude.calls).toHaveLength(0);
  });

  it("accepts the footer request, and it does not need an AI key", async () => {
    // It gets as far as reading the site (the stand-in database throws there):
    // it is not turned away for the missing key, and no AI is called.
    const claude = createMockClaude([]);
    for (const ai of [null, { client: claude }]) {
      const out = await runGeneration(
        { actor, ai },
        { kind: "footer", siteId: SITE_ID, baseVersion: 1 },
      );
      expect(out).not.toEqual({ ok: false, code: "ai_not_set_up" });
      expect(out).not.toEqual({ ok: false, code: "invalid_request" });
    }
    expect(claude.calls).toHaveLength(0);
    expect(
      await runGeneration(
        { actor, ai: null },
        { kind: "footer", siteId: SITE_ID },
      ),
    ).toEqual({ ok: false, code: "invalid_request" });
  });

  it("accepts the reviews request, and it does not need an AI key (P3.25a)", async () => {
    const claude = createMockClaude([]);
    for (const ai of [null, { client: claude }]) {
      const out = await runGeneration(
        { actor, ai },
        { kind: "reviews", siteId: SITE_ID, baseVersion: 1 },
      );
      expect(out).not.toEqual({ ok: false, code: "ai_not_set_up" });
      expect(out).not.toEqual({ ok: false, code: "invalid_request" });
    }
    expect(claude.calls).toHaveLength(0);
    expect(
      await runGeneration(
        { actor, ai: null },
        { kind: "reviews", siteId: SITE_ID },
      ),
    ).toEqual({ ok: false, code: "invalid_request" });
  });

  it("accepts the photos request, and it does not need an AI key (P3.25c)", async () => {
    const claude = createMockClaude([]);
    for (const ai of [null, { client: claude }]) {
      const out = await runGeneration(
        { actor, ai },
        { kind: "photos", siteId: SITE_ID, baseVersion: 1 },
      );
      expect(out).not.toEqual({ ok: false, code: "ai_not_set_up" });
      expect(out).not.toEqual({ ok: false, code: "invalid_request" });
    }
    expect(claude.calls).toHaveLength(0);
    expect(
      await runGeneration(
        { actor, ai: null },
        { kind: "photos", siteId: SITE_ID },
      ),
    ).toEqual({ ok: false, code: "invalid_request" });
  });

  it("says AI is not set up when there is no key, and writes nothing", async () => {
    // `untouchedDb` throws if used: no site is created for a key that is missing.
    for (const request of [
      { kind: "create", answers: bakery() },
      { kind: "all", siteId: SITE_ID, baseVersion: 1 },
      { kind: "section", siteId: SITE_ID, baseVersion: 1, sectionId: "sec_x" },
    ]) {
      expect(await runGeneration({ actor, ai: null }, request)).toEqual({
        ok: false,
        code: "ai_not_set_up",
      });
    }
  });
});

describe("runGeneration: the AI limits are checked before anything is created, called or saved (P3.7)", () => {
  const settings = (limits: Record<string, number> = {}) => ({
    data: {
      id: actor.organisationId,
      name: "Agency",
      organisation_settings: {
        organisation_id: actor.organisationId,
        agency_name: "Agency",
        logo_path: null,
        email_sender_name: null,
        email_sender_address: null,
        support_email: null,
        features: {},
        limits,
      },
    },
    error: null,
  });
  const snapshot = (
    used: Partial<{
      day_requests: number;
      month_tokens: number;
      site_hour_requests: number;
      site_in_flight: number;
    }>,
  ) => ({
    data: [
      {
        day_requests: 0,
        month_tokens: 0,
        site_hour_requests: 0,
        site_in_flight: 0,
        ...used,
      },
    ],
    error: null,
  });
  const create = { kind: "create", answers: bakery() };

  it.each([
    ["the day", { day_requests: 100 }, "limit_day"],
    ["the month", { month_tokens: 500_000 }, "limit_month"],
  ] as const)(
    "reaching %s ends a first write with its own code: no site, no AI call, nothing logged",
    async (_name, used, code) => {
      const fake = fakeSupabase({
        organisations: [settings()],
        "rpc:ai_usage_snapshot": [snapshot(used)],
      });
      const claude = createMockClaude([]);
      const outcome = await runGeneration(
        { actor: { ...actor, db: fake.db }, ai: { client: claude } },
        create,
      );
      // No site in the outcome: nothing was saved, so the answers stay on the page.
      expect(outcome).toEqual({ ok: false, code });
      expect(claude.calls).toHaveLength(0);
      expect(fake.calls.map((c) => c.target)).toEqual([
        "organisations",
        "rpc:ai_usage_snapshot",
      ]);
      expect(fake.unused()).toEqual([]);
    },
  );

  it("uses the organisation's own limits, not the defaults", async () => {
    const fake = fakeSupabase({
      organisations: [settings({ aiRequestsPerDay: 3 })],
      "rpc:ai_usage_snapshot": [snapshot({ day_requests: 3 })],
    });
    const outcome = await runGeneration(
      {
        actor: { ...actor, db: fake.db },
        ai: { client: createMockClaude([]) },
      },
      create,
    );
    expect(outcome).toEqual({ ok: false, code: "limit_day" });
  });

  it("a limit of 0 turns the AI off for the organisation", async () => {
    const fake = fakeSupabase({
      organisations: [settings({ aiTokensPerMonth: 0 })],
      "rpc:ai_usage_snapshot": [snapshot({})],
    });
    const outcome = await runGeneration(
      {
        actor: { ...actor, db: fake.db },
        ai: { client: createMockClaude([]) },
      },
      create,
    );
    expect(outcome).toEqual({ ok: false, code: "limit_month" });
  });

  it("fails closed when the limits cannot be read: nothing is spent, and the server log has the kind of error only", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fake = fakeSupabase({
      organisations: [
        { data: null, error: { message: "secret sk-ant-xyz down" } },
      ],
    });
    const claude = createMockClaude([]);
    const outcome = await runGeneration(
      { actor: { ...actor, db: fake.db }, ai: { client: claude } },
      create,
    );
    expect(outcome).toEqual({ ok: false, code: "unexpected" });
    expect(claude.calls).toHaveLength(0);
    expect(fake.calls.map((c) => c.target)).toEqual(["organisations"]);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("sk-ant");
  });
});

describe("the server action and the auth seam", () => {
  it("answers 'not signed in' when nobody is signed in, without a key and without a database", async () => {
    expect(await resolveGenerationActor()).toBeNull();
    expect(
      await generateSiteAction({ kind: "create", answers: bakery() }),
    ).toEqual({ ok: false, code: "not_signed_in" });
  });

  it("answers an invalid request before anything else", async () => {
    expect(await generateSiteAction({ kind: "nope" })).toEqual({
      ok: false,
      code: "invalid_request",
    });
  });
});

describe("outcomeFor", () => {
  const usage = { inputTokens: 10, outputTokens: 5, calls: 2 };

  it("maps each AI error to its own code and reports the tokens it spent", () => {
    for (const code of [
      "api_error",
      "timeout",
      "no_output",
      "truncated",
      "invalid_output",
    ] as const) {
      expect(
        outcomeFor(new AiGenerationError(code, "boom", { usage })),
      ).toEqual({ ok: false, code, usage });
    }
  });

  it("maps repository errors: not found, conflict, unreadable; anything else is a failed save", () => {
    const code = (c: ConstructorParameters<typeof SiteRepositoryError>[0]) =>
      outcomeFor(new SiteRepositoryError(c, "x"), {}) as { code: string };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(code("not_found").code).toBe("not_found");
    expect(code("conflict").code).toBe("conflict");
    expect(code("unreadable").code).toBe("unreadable");
    expect(code("invalid").code).toBe("save_failed");
    expect(code("query_failed").code).toBe("save_failed");
  });

  it("maps a usage error: a company that is not there is not found; anything else is unexpected and logged by name only", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(
      outcomeFor(new UsageError("not_found", "no such company sk-secret")),
    ).toEqual({ ok: false, code: "not_found" });
    expect(spy).not.toHaveBeenCalled();
    expect(
      outcomeFor(new UsageError("query_failed", "db down sk-secret")),
    ).toEqual({ ok: false, code: "unexpected" });
    expect(JSON.stringify(spy.mock.calls)).not.toContain("sk-secret");
    expect(JSON.stringify(spy.mock.calls)).toContain("UsageError");
  });

  it("maps the flow's own failures, and anything unknown to 'unexpected'", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(outcomeFor(new GenerationFailure("no_answers"))).toEqual({
      ok: false,
      code: "no_answers",
    });
    expect(outcomeFor(new TypeError("x"))).toEqual({
      ok: false,
      code: "unexpected",
    });
    expect(outcomeFor("a string")).toEqual({ ok: false, code: "unexpected" });
  });

  it("carries the saved site and the tokens spent before the failure, and nothing else", () => {
    const view = siteView(SITE_ID, 1, spec());
    const out = outcomeFor(new GenerationFailure("no_answers"), {
      site: view,
      usage,
    });
    expect(out).toEqual({ ok: false, code: "no_answers", site: view, usage });
    // No calls answered, no usage to report.
    expect(
      outcomeFor(new GenerationFailure("no_answers"), {
        usage: { inputTokens: 0, outputTokens: 0, calls: 0 },
      }),
    ).toEqual({ ok: false, code: "no_answers" });
  });

  it("never lets a message, a cause, an issue list or a key reach the browser", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secret = "sk-ant-SECRET-key-in-a-message";
    const errors = [
      new AiGenerationError("api_error", secret, {
        usage,
        cause: new Error(secret),
        issues: [{ code: "custom", message: secret, path: ["a"] }],
      }),
      new SiteRepositoryError("query_failed", secret, {
        cause: new Error(secret),
      }),
      new Error(secret),
    ];
    for (const error of errors) {
      expect(JSON.stringify(outcomeFor(error))).not.toContain(secret);
    }
    // The server log gets the kind of error, not its message.
    for (const call of spy.mock.calls) {
      expect(JSON.stringify(call)).not.toContain(secret);
    }
  });
});

describe("siteView", () => {
  it("lists only the sections the AI writes, with their page", () => {
    const view = siteView(SITE_ID, 3, spec());
    expect(view.siteId).toBe(SITE_ID);
    expect(view.version).toBe(3);
    for (const page of view.pages) {
      for (const section of page.sections) {
        expect(["hero", "about", "services", "contact"]).toContain(
          section.type,
        );
      }
    }
  });
});

describe("siteIsWritten", () => {
  it("is false for a site that has only its answers (no sections yet), true once it has any", () => {
    const written = spec();
    expect(siteIsWritten(written)).toBe(true);
    const answersOnly = {
      ...written,
      pages: written.pages.map((page) => ({ ...page, sections: [] })),
    };
    expect(siteIsWritten(answersOnly)).toBe(false);
  });
});

describe("the timeout message", () => {
  it("says the model took too long, not that it may be busy", () => {
    expect(FAILURE.timeout).toEqual({
      title: "The AI took too long",
      body: "It did not finish writing in time. Nothing was changed. Try again, or use a faster model.",
    });
  });
});
