import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveGenerationActor } from "@/crm/generation/actor";
import {
  E2E_ACTOR_ENV,
  E2E_AUTHOR_ID,
  E2E_ORGANISATION_ID,
  E2E_PROJECT_ID,
  e2eActor,
  e2eActorEnabled,
} from "@/crm/generation/e2e-actor";

// P3.9: the end-to-end test's actor must be impossible to reach in a real
// environment. Each condition below is checked on its own: it is enough by
// itself to switch the actor off.

afterEach(() => vi.unstubAllEnvs());

const LOCAL = "http://127.0.0.1:54621";

/** An environment where every condition holds; each test breaks one. */
function allOn(): Record<string, string | undefined> {
  return {
    [E2E_ACTOR_ENV]: "true",
    NEXT_PUBLIC_SUPABASE_URL: LOCAL,
    SUPABASE_SECRET_KEY: "local-secret-key",
  };
}

describe("the test actor", () => {
  it("is on when every condition holds, and its ids are fixed", () => {
    const env = allOn();
    expect(e2eActorEnabled(env)).toBe(true);
    const actor = e2eActor(env);
    expect(actor).toMatchObject({
      organisationId: E2E_ORGANISATION_ID,
      projectId: E2E_PROJECT_ID,
      authorId: E2E_AUTHOR_ID,
    });
    expect(actor?.db).toBeDefined();
  });

  it("is off by default: nothing set", () => {
    expect(e2eActorEnabled({})).toBe(false);
    expect(e2eActor({})).toBeNull();
  });

  it("is off unless the flag is exactly 'true'", () => {
    for (const value of [
      "",
      "false",
      "1",
      "TRUE",
      "True",
      "yes",
      " true",
      "true ",
    ]) {
      const env = { ...allOn(), [E2E_ACTOR_ENV]: value };
      expect(e2eActorEnabled(env), JSON.stringify(value)).toBe(false);
      expect(e2eActor(env), JSON.stringify(value)).toBeNull();
    }
    const unset = allOn();
    delete unset[E2E_ACTOR_ENV];
    expect(e2eActor(unset)).toBeNull();
  });

  it("is off on Vercel, even with the flag, a local address and a key", () => {
    for (const value of ["1", "true", "anything"]) {
      expect(e2eActor({ ...allOn(), VERCEL: value }), value).toBeNull();
    }
  });

  it("is off when the database is not on this machine", () => {
    for (const url of [
      "https://abcdefgh.supabase.co",
      "https://127.0.0.1.example.com",
      "http://localhost.evil.example",
      "http://10.0.0.5:54321", // a private address is not this machine
      "http://0.0.0.0:54321",
      "not a url",
      "",
    ]) {
      const env = { ...allOn(), NEXT_PUBLIC_SUPABASE_URL: url };
      expect(e2eActor(env), url).toBeNull();
    }
    const unset = allOn();
    delete unset.NEXT_PUBLIC_SUPABASE_URL;
    expect(e2eActor(unset)).toBeNull();
  });

  it("accepts the local addresses the Supabase CLI prints", () => {
    for (const url of [
      "http://127.0.0.1:54621",
      "http://localhost:54621",
      "http://[::1]:54621",
    ]) {
      expect(
        e2eActor({ ...allOn(), NEXT_PUBLIC_SUPABASE_URL: url }),
        url,
      ).not.toBeNull();
    }
  });

  it("is off without the server key", () => {
    expect(e2eActor({ ...allOn(), SUPABASE_SECRET_KEY: "" })).toBeNull();
    const unset = allOn();
    delete unset.SUPABASE_SECRET_KEY;
    expect(e2eActor(unset)).toBeNull();
  });
});

describe("resolveGenerationActor (the real seam)", () => {
  it("is null in a plain environment: nobody is signed in", async () => {
    vi.stubEnv(E2E_ACTOR_ENV, undefined);
    expect(await resolveGenerationActor()).toBeNull();
  });

  it("is null when the flag is on but the database is not local", async () => {
    vi.stubEnv(E2E_ACTOR_ENV, "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcdefgh.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "a-real-looking-key");
    expect(await resolveGenerationActor()).toBeNull();
  });

  it("is the test actor only when every condition holds", async () => {
    vi.stubEnv(E2E_ACTOR_ENV, "true");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", LOCAL);
    vi.stubEnv("SUPABASE_SECRET_KEY", "local-secret-key");
    expect(await resolveGenerationActor()).toMatchObject({
      organisationId: E2E_ORGANISATION_ID,
    });
    vi.stubEnv("VERCEL", "1");
    expect(await resolveGenerationActor()).toBeNull();
  });
});
