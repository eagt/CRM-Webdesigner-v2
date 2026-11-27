import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { E2E_ORGANISATION_ID } from "@/crm/generation/e2e-actor";
import { allParams, storedPlanFor } from "@/app/(site)/dev/stored/plan";
import { siteSpecSchema } from "@/spec";
import studio from "../fixtures/spec/valid-studio.json";

// P3.9: the preview of a STORED site (`/dev/stored/<site id>`) is a testing aid
// that reads the database, so it is shown only with BOTH switches on: the
// /dev previews and the end-to-end test actor. It reads only the test actor's
// own organisation.

const getSite = vi.hoisted(() => vi.fn());
vi.mock("@/crm/site-repository", () => ({ getSite }));

const NOT_FOUND = /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/;
const SITE = "11111111-1111-4111-8111-111111111111";
const spec = siteSpecSchema.parse(studio);

function switchesOn() {
  vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
  vi.stubEnv("ENABLE_E2E_ACTOR", "true");
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54621");
  vi.stubEnv("SUPABASE_SECRET_KEY", "local-secret-key");
}

beforeEach(() => {
  getSite.mockReset();
  getSite.mockResolvedValue({ current: { spec } });
});
afterEach(() => vi.unstubAllEnvs());

describe("the stored-site preview", () => {
  it("builds one placeholder, never a real site", () => {
    expect(allParams()).toEqual([{ siteId: "off", slug: [] }]);
  });

  it("renders the saved spec, reading only the test organisation", async () => {
    switchesOn();
    const { plan } = await storedPlanFor(SITE, []);
    expect(plan.head.lang).toBe(spec.meta.language);
    expect(getSite).toHaveBeenCalledWith(expect.anything(), {
      organisationId: E2E_ORGANISATION_ID,
      siteId: SITE,
    });
  });

  it("is a 404, and reads nothing, while the previews are off", async () => {
    switchesOn();
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "");
    await expect(storedPlanFor(SITE, [])).rejects.toThrow(NOT_FOUND);
    expect(getSite).not.toHaveBeenCalled();
  });

  it("is a 404, and reads nothing, while the test actor is off", async () => {
    switchesOn();
    for (const [name, value] of [
      ["ENABLE_E2E_ACTOR", ""],
      ["VERCEL", "1"],
      ["NEXT_PUBLIC_SUPABASE_URL", "https://abcdefgh.supabase.co"],
    ] as const) {
      switchesOn();
      vi.stubEnv(name, value);
      await expect(storedPlanFor(SITE, []), name).rejects.toThrow(NOT_FOUND);
    }
    expect(getSite).not.toHaveBeenCalled();
  });

  it("is a 404 for an id that is not a UUID, without asking the database", async () => {
    switchesOn();
    for (const id of ["off", "not-a-uuid", "../x", SITE + "0"]) {
      await expect(storedPlanFor(id, []), id).rejects.toThrow(NOT_FOUND);
    }
    expect(getSite).not.toHaveBeenCalled();
  });

  it("is a 404 for a site that is not there, and for a page the spec does not have", async () => {
    switchesOn();
    getSite.mockRejectedValueOnce(new Error("not_found"));
    await expect(storedPlanFor(SITE, [])).rejects.toThrow(NOT_FOUND);
    await expect(storedPlanFor(SITE, ["nope"])).rejects.toThrow(NOT_FOUND);
  });
});
