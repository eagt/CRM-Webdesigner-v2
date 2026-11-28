import { afterEach, describe, expect, it, vi } from "vitest";
import { generateSiteAction } from "@/crm/generation/actions";
import { resolveGenerationActor } from "@/crm/generation/actor";
import { bakery } from "../ai/helpers";

// P3.8: nobody who is not signed in can generate. There is no public,
// no-login questionnaire, so the server action must refuse before it reads the
// database, reads the organisation's AI settings, builds an AI client, calls
// the AI or writes. These tests mock every one of those modules and assert
// they were never called; checking the outcome code alone would not notice a
// read or a call that happens before the refusal.

const spies = vi.hoisted(() => ({
  resolveAiClient: vi.fn(),
  getOrganisationSettings: vi.fn(),
  reserveAiCall: vi.fn(),
  finishAiCall: vi.fn(),
  createSiteFromAnswers: vi.fn(),
  getSite: vi.fn(),
  saveSite: vi.fn(),
  generateSpecFromAnswers: vi.fn(),
  generateSectionContent: vi.fn(),
  claudeClientFromEnv: vi.fn(),
  createLlmClient: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("@/crm/ai-provider-settings-repository", () => ({
  resolveAiClient: spies.resolveAiClient,
}));
vi.mock("@/crm/organisation-settings-repository", () => ({
  getOrganisationSettings: spies.getOrganisationSettings,
}));
vi.mock("@/crm/ai-usage-repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/crm/ai-usage-repository")>()),
  reserveAiCall: spies.reserveAiCall,
  finishAiCall: spies.finishAiCall,
}));
vi.mock("@/crm/questionnaire-repository", () => ({
  createSiteFromAnswers: spies.createSiteFromAnswers,
}));
vi.mock("@/crm/site-repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/crm/site-repository")>()),
  getSite: spies.getSite,
  saveSite: spies.saveSite,
}));
vi.mock("@/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ai")>()),
  generateSpecFromAnswers: spies.generateSpecFromAnswers,
  generateSectionContent: spies.generateSectionContent,
  claudeClientFromEnv: spies.claudeClientFromEnv,
  createLlmClient: spies.createLlmClient,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: spies.createClient }));
// Nobody is signed in: the session has no person (P5.1). `next/headers` is
// not available outside a request, so the session module is the fake.
vi.mock("@/crm/auth/session", () => ({
  getSignedInUser: vi.fn(async () => null),
  createSessionClient: vi.fn(async () => null),
}));
// The real actor, wrapped only so the test can see it was asked.
vi.mock("@/crm/generation/actor", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/crm/generation/actor")>();
  return {
    ...actual,
    resolveGenerationActor: vi.fn(actual.resolveGenerationActor),
  };
});

/** A valid create request whose business name is five million characters long. */
function oversizedCreate() {
  const answers = bakery();
  return {
    kind: "create",
    answers: {
      ...answers,
      business: { ...answers.business, name: "x".repeat(5_000_000) },
    },
  };
}

const SITE_ID = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

/** Nothing that reads, writes, bills or reaches the network was touched. */
function expectNothingTouched(fetchSpy: ReturnType<typeof vi.spyOn>) {
  for (const [name, spy] of Object.entries(spies)) {
    expect(spy, `${name} was called`).not.toHaveBeenCalled();
  }
  expect(fetchSpy).not.toHaveBeenCalled();
}

describe("generateSiteAction with nobody signed in (P3.8)", () => {
  it("resolves no actor for a request with no signed-in person", async () => {
    expect(await resolveGenerationActor()).toBeNull();
  });

  const requests: Array<[string, unknown]> = [
    ["create", { kind: "create", answers: bakery() }],
    ["all", { kind: "all", siteId: SITE_ID, baseVersion: 1 }],
    [
      "section",
      {
        kind: "section",
        siteId: SITE_ID,
        baseVersion: 1,
        sectionId: "sec_home_hero",
      },
    ],
  ];

  it.each(requests)(
    "refuses a %s request before any read, write or AI call",
    async (_name, request) => {
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      vi.mocked(resolveGenerationActor).mockClear();

      expect(await generateSiteAction(request)).toEqual({
        ok: false,
        code: "not_signed_in",
      });

      expect(resolveGenerationActor).toHaveBeenCalledTimes(1);
      expectNothingTouched(fetchSpy);
    },
  );

  const unusable: Array<[string, unknown]> = [
    ["null", null],
    ["a string", "create"],
    ["an unknown kind", { kind: "delete", siteId: SITE_ID }],
    [
      "a request with an organisation in it",
      {
        kind: "all",
        siteId: SITE_ID,
        baseVersion: 1,
        organisationId: "00000000-0000-4000-8000-000000000001",
      },
    ],
    ["an oversized payload", oversizedCreate()],
    [
      "an oversized section id",
      {
        kind: "section",
        siteId: SITE_ID,
        baseVersion: 1,
        sectionId: "s".repeat(5_000_000),
      },
    ],
  ];

  it.each(unusable)(
    "refuses %s without reading, writing or calling anything",
    async (_name, request) => {
      const fetchSpy = vi.spyOn(globalThis, "fetch");

      const outcome = await generateSiteAction(request);

      // Refused as a bad request: the request is checked first.
      expect(outcome).toEqual({ ok: false, code: "invalid_request" });
      expectNothingTouched(fetchSpy);
    },
  );
});
