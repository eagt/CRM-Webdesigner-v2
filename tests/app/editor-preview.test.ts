import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { E2E_ORGANISATION_ID } from "@/crm/generation/e2e-actor";
import {
  loadStoredSite,
  loadStoredSpec,
} from "@/app/(app)/dev/editor/stored/load";
import { siteSpecSchema } from "@/spec";
import { proxy } from "@/proxy";
import studio from "../fixtures/spec/valid-studio.json";

// P4.1: the editor shell is reachable in two dev places, and the one that reads
// a stored site is a real 404 anywhere the test actor is off.
//
// - /dev/editor/fixture/<name>: fixed data, needs only the /dev previews flag.
// - /dev/editor/stored/<site id>: reads the database, needs the previews flag
//   AND the test actor (the same switches as /dev/stored, P3.9). `src/proxy.ts`
//   gives the real 404 status; `loadStoredSpec` is the second line.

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
  getSite.mockResolvedValue({ current: { spec, version: 4 } });
});
afterEach(() => vi.unstubAllEnvs());

/** Each way the test actor can be switched off, one at a time. */
const ACTOR_OFF = [
  ["ENABLE_E2E_ACTOR", ""],
  ["ENABLE_E2E_ACTOR", "1"],
  ["VERCEL", "1"],
  ["NEXT_PUBLIC_SUPABASE_URL", "https://abcdefgh.supabase.co"],
  ["NEXT_PUBLIC_SUPABASE_URL", ""],
  ["SUPABASE_SECRET_KEY", ""],
] as const;

describe("the proxy in front of the editor's dev addresses", () => {
  const run = (path: string) =>
    proxy(new NextRequest(`http://localhost:3100${path}`));
  const passes = (response: Response) =>
    response.headers.get("x-middleware-next") === "1";
  const STORED = [
    `/dev/editor/stored/${SITE}`,
    "/dev/editor/stored/off",
    "/dev/editor/stored",
    "/dev/editor/stored/",
  ];

  it("answers a real 404 for the stored editor while the previews are off, whatever the actor", () => {
    switchesOn();
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "");
    for (const path of STORED) {
      expect(run(path).status, path).toBe(404);
    }
  });

  it("answers a real 404 for the stored editor wherever the test actor is off", () => {
    for (const [name, value] of ACTOR_OFF) {
      switchesOn();
      vi.stubEnv(name, value);
      for (const path of STORED) {
        const response = run(path);
        expect(response.status, `${name}=${value} ${path}`).toBe(404);
        expect(passes(response), `${name}=${value} ${path}`).toBe(false);
      }
    }
  });

  it("lets the stored editor through only with the previews and the test actor on", () => {
    switchesOn();
    for (const path of STORED) {
      expect(passes(run(path)), path).toBe(true);
    }
  });

  it("lets the fixed-data editor through with only the previews on, and 404s it without", () => {
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
    vi.stubEnv("ENABLE_E2E_ACTOR", "");
    expect(passes(run("/dev/editor/fixture/valid-studio"))).toBe(true);
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "");
    expect(run("/dev/editor/fixture/valid-studio").status).toBe(404);
  });

  it("does not mistake another address for the stored editor", () => {
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
    vi.stubEnv("ENABLE_E2E_ACTOR", "");
    // Not under /dev/editor/stored: the actor is not asked about these.
    for (const path of [
      "/dev/editor/storedx",
      "/dev/editor/fixture/stored",
      "/dev/site/valid-studio",
    ]) {
      expect(passes(run(path)), path).toBe(true);
    }
  });
});

describe("loadStoredSpec (the second line)", () => {
  it("returns the current spec, reading only the test organisation", async () => {
    switchesOn();
    expect(await loadStoredSpec(SITE)).toBe(spec);
    expect(getSite).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      organisationId: E2E_ORGANISATION_ID,
      siteId: SITE,
    });
  });

  it("also returns the version the editor saves on top of (P4.7)", async () => {
    switchesOn();
    expect(await loadStoredSite(SITE)).toEqual({ spec, version: 4 });
  });

  it("is a 404, and reads nothing, while the previews are off", async () => {
    switchesOn();
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "");
    await expect(loadStoredSite(SITE)).rejects.toThrow(NOT_FOUND);
    await expect(loadStoredSpec(SITE)).rejects.toThrow(NOT_FOUND);
    expect(getSite).not.toHaveBeenCalled();
  });

  it("is a 404, and reads nothing, wherever the test actor is off", async () => {
    for (const [name, value] of ACTOR_OFF) {
      switchesOn();
      vi.stubEnv(name, value);
      await expect(loadStoredSpec(SITE), `${name}=${value}`).rejects.toThrow(
        NOT_FOUND,
      );
    }
    expect(getSite).not.toHaveBeenCalled();
  });

  it("is a 404 for an id that is not a UUID, without asking the database", async () => {
    switchesOn();
    for (const id of ["off", "not-a-uuid", "../x", SITE + "0"]) {
      await expect(loadStoredSpec(id), id).rejects.toThrow(NOT_FOUND);
    }
    expect(getSite).not.toHaveBeenCalled();
  });

  it("is a 404 for a site that is not there or cannot be opened", async () => {
    switchesOn();
    getSite.mockRejectedValueOnce(new Error("not_found"));
    await expect(loadStoredSpec(SITE)).rejects.toThrow(NOT_FOUND);
  });
});
