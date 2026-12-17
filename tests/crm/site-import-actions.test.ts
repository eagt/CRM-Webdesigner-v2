import { afterEach, describe, expect, it, vi } from "vitest";
import { importSiteAction, readSiteAction } from "@/crm/site-import/actions";
import { FAILURE } from "@/crm/site-import/strings";
import { bakerySite } from "../ai/scrape-helpers";

// P7.10: the two server actions of the import screen. Nobody signed in: they
// refuse before they read the AI settings, open a session client, fetch
// anything or call the AI (P3.8: no anonymous actor, ever). Signed in: the
// person's own client goes to storage and the organisation's AI to the
// mapping. The steps themselves are tested in site-import-run.test.ts.

const spies = vi.hoisted(() => ({
  actor: vi.fn(),
  resolveAiClient: vi.fn(),
  createSessionClient: vi.fn(),
  readSite: vi.fn(),
  importSite: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/crm/generation/actor", () => ({
  resolveGenerationActor: spies.actor,
  resolveNoCompany: async () => null,
}));
vi.mock("@/crm/ai-provider-settings-repository", () => ({
  resolveAiClient: spies.resolveAiClient,
}));
vi.mock("@/crm/auth/session", () => ({
  getSignedInUser: vi.fn(async () => null),
  createSessionClient: spies.createSessionClient,
}));

const failure = (code: keyof typeof FAILURE) => ({
  ok: false,
  failure: { code, ...FAILURE[code] },
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("site import actions: nobody signed in", () => {
  it("refuse with nothing read, opened, fetched or called", async () => {
    spies.actor.mockResolvedValue(null);
    vi.stubGlobal("fetch", spies.fetch);
    const site = bakerySite();
    expect(await readSiteAction({ address: "fennel.example" })).toEqual(
      failure("not_signed_in"),
    );
    expect(
      await importSiteAction({
        address: "https://fennel.example/",
        site,
        style: {
          brandColor: null,
          headingFont: "Playfair Display",
          bodyFont: "Source Sans 3",
        },
      }),
    ).toEqual(failure("not_signed_in"));
    expect(spies.resolveAiClient).not.toHaveBeenCalled();
    expect(spies.createSessionClient).not.toHaveBeenCalled();
    expect(spies.fetch).not.toHaveBeenCalled();
  });
});

describe("site import actions: signed in", () => {
  it("pass the person's own client, the organisation's AI and the storage address to the steps", async () => {
    vi.resetModules();
    vi.doMock("@/crm/site-import/run", () => ({
      readSite: spies.readSite,
      importSite: spies.importSite,
    }));
    const actions = await import("@/crm/site-import/actions");
    const actor = {
      db: {},
      organisationId: "org",
      projectId: "p",
      authorId: "a",
    };
    const ai = { client: {}, model: "m" };
    const personDb = { person: true };
    spies.actor.mockResolvedValue(actor);
    spies.resolveAiClient.mockResolvedValue(ai);
    spies.createSessionClient.mockResolvedValue(personDb);
    spies.readSite.mockResolvedValue({ ok: true });
    spies.importSite.mockResolvedValue({ ok: true });
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54621");
    try {
      await actions.readSiteAction({ address: "x" });
      await actions.importSiteAction({ address: "y" });
    } finally {
      vi.unstubAllEnvs();
      vi.doUnmock("@/crm/site-import/run");
    }
    for (const [deps, request] of [
      spies.readSite.mock.calls[0]!,
      spies.importSite.mock.calls[0]!,
    ] as [Record<string, unknown>, unknown][]) {
      expect(deps.actor).toBe(actor);
      expect(deps.ai).toBe(ai);
      expect(deps.personDb).toBe(personDb);
      expect(deps.apiUrl).toBe("http://127.0.0.1:54621");
      // The app's network: nothing passed, so the guarded, pinned fetch (P7.8).
      expect(deps.network).toEqual({});
      expect(request).toBeTruthy();
    }
    expect(spies.resolveAiClient).toHaveBeenCalledWith(actor.db, "org");
  });
});
