import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runGeneration } from "@/crm/generation/run";
import { generationRequestSchema } from "@/crm/generation/types";
import type { Database } from "@/types/database.types";
import { siteSpecSchema, starterSpec } from "@/spec";
import { createMockClaude } from "../mocks/claude";
import { bakery } from "../ai/helpers";

// Saving the answers needs no AI: the questionnaire is saved as a site (version
// 1) when it is finished, before any AI is asked (P3.15). The repository and
// the permission check are stand-ins here; the real ones are tested against the
// real database in tests/integration.

const permission = vi.hoisted(() => ({ may: vi.fn(async () => true) }));
vi.mock("@/crm/generation/permission", () => ({
  mayStartWriting: permission.may,
}));
const repo = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/crm/questionnaire-repository", () => ({
  createSiteFromAnswers: repo.create,
}));
vi.mock("@/crm/auth/session", () => ({
  getSignedInUser: async () => null,
  createSessionClient: async () => null,
}));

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

const starter = () =>
  starterSpec(bakery(), {
    siteId: SITE_ID,
    now: "2026-01-01T00:00:00.000Z",
    updatedBy: actor.authorId,
  });

afterEach(() => {
  permission.may.mockReset();
  permission.may.mockImplementation(async () => true);
  repo.create.mockReset();
});

describe("the save request", () => {
  it("is just the answers", () => {
    expect(
      generationRequestSchema.safeParse({ kind: "save", answers: bakery() })
        .success,
    ).toBe(true);
    for (const extra of [
      { projectId: actor.projectId },
      { siteId: SITE_ID },
      { baseVersion: 1 },
    ]) {
      expect(
        generationRequestSchema.safeParse({
          kind: "save",
          answers: bakery(),
          ...extra,
        }).success,
      ).toBe(false);
    }
    expect(generationRequestSchema.safeParse({ kind: "save" }).success).toBe(
      false,
    );
  });
});

describe("runGeneration: save", () => {
  it("saves the answers as version 1 without any AI, even when no AI is set up", async () => {
    repo.create.mockResolvedValue({
      id: SITE_ID,
      current: { version: 1, spec: siteSpecSchema.parse(starter()) },
    });
    const outcome = await runGeneration(
      { actor, ai: null },
      { kind: "save", answers: bakery() },
    );
    expect(outcome).toMatchObject({
      ok: true,
      did: "save",
      warnings: [],
      usage: { inputTokens: 0, outputTokens: 0, calls: 0 },
      site: { siteId: SITE_ID, version: 1 },
    });
    expect(repo.create).toHaveBeenCalledTimes(1);
    // The organisation, project and author are the actor's, never the request's.
    expect(repo.create.mock.calls[0]?.[1]).toMatchObject({
      organisationId: actor.organisationId,
      projectId: actor.projectId,
      authorId: actor.authorId,
    });
  });

  it("never calls the AI or reads a limit when one is set up", async () => {
    repo.create.mockResolvedValue({
      id: SITE_ID,
      current: { version: 1, spec: siteSpecSchema.parse(starter()) },
    });
    const claude = createMockClaude([]);
    const outcome = await runGeneration(
      { actor, ai: { client: claude } },
      { kind: "save", answers: bakery() },
    );
    expect(outcome.ok).toBe(true);
    expect(claude.calls).toHaveLength(0);
  });

  it("says nobody is signed in when there is no actor, and saves nothing", async () => {
    expect(
      await runGeneration(
        { actor: null, ai: null },
        { kind: "save", answers: bakery() },
      ),
    ).toEqual({ ok: false, code: "not_signed_in" });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("refuses someone who may not write here, before anything is saved", async () => {
    permission.may.mockImplementation(async () => false);
    expect(
      await runGeneration(
        { actor, ai: null },
        { kind: "save", answers: bakery() },
      ),
    ).toEqual({ ok: false, code: "not_allowed" });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("says the request is invalid for answers that do not pass, and saves nothing", async () => {
    expect(
      await runGeneration(
        { actor, ai: null },
        { kind: "save", answers: { business: { name: "x" } } },
      ),
    ).toEqual({ ok: false, code: "invalid_request" });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("says the answers could not be saved when the database fails, with no detail", async () => {
    repo.create.mockRejectedValue(new Error("connection reset by 10.0.0.1"));
    const outcome = await runGeneration(
      { actor, ai: null },
      { kind: "save", answers: bakery() },
    );
    expect(outcome).toMatchObject({ ok: false });
    expect(JSON.stringify(outcome)).not.toContain("10.0.0.1");
  });
});

describe("runGeneration: write needs the AI, but only after the site is checked", () => {
  it("says AI is not set up when there is no key, before the site is looked at", async () => {
    expect(
      await runGeneration(
        { actor, ai: null },
        { kind: "write", siteId: SITE_ID, baseVersion: 1 },
      ),
    ).toEqual({ ok: false, code: "ai_not_set_up" });
  });

  it("is a request for a site and a version, like writing again", () => {
    expect(
      generationRequestSchema.safeParse({
        kind: "write",
        siteId: SITE_ID,
        baseVersion: 1,
      }).success,
    ).toBe(true);
    for (const bad of [
      { kind: "write", siteId: "no", baseVersion: 1 },
      { kind: "write", siteId: SITE_ID, baseVersion: 0 },
      { kind: "write", siteId: SITE_ID },
      { kind: "write", answers: bakery() },
    ]) {
      expect(generationRequestSchema.safeParse(bad).success).toBe(false);
    }
  });
});
