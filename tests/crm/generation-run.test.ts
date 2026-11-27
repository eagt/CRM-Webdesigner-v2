import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiGenerationError } from "@/ai";
import { resolveGenerationActor } from "@/crm/generation/actor";
import { generateSiteAction } from "@/crm/generation/actions";
import {
  GenerationFailure,
  outcomeFor,
  siteView,
} from "@/crm/generation/outcome";
import { runGeneration } from "@/crm/generation/run";
import { SiteRepositoryError } from "@/crm/sites";
import type { Database } from "@/types/database.types";
import { createMockClaude } from "../mocks/claude";
import { bakery } from "../ai/helpers";
import { siteSpecSchema } from "@/spec";
import { validSpec } from "../spec/helpers";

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
  projectId: "00000000-0000-4000-8000-0000000000aa",
  authorId: "00000000-0000-4000-8000-0000000000bb",
};
const SITE_ID = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";

afterEach(() => vi.restoreAllMocks());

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
      // The organisation, project and author are never the browser's to choose.
      {
        kind: "all",
        siteId: SITE_ID,
        baseVersion: 1,
        organisationId: actor.organisationId,
      },
      { kind: "section", siteId: SITE_ID, baseVersion: 1, sectionId: "" },
      { kind: "create", answers: { business: { name: "x" } } },
      { kind: "create", answers: bakery(), projectId: actor.projectId },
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

describe("the server action and the auth seam", () => {
  it("answers 'not signed in' to everyone until auth exists (P5), without a key and without a database", async () => {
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
