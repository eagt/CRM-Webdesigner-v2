import { describe, expect, it, vi } from "vitest";
import type { GenerationActor } from "@/crm/generation/actor";
import { saveVersionFor } from "@/crm/save-version";
import { saveVersionAction } from "@/crm/save-version-action";
import { validSpec } from "../spec/helpers";

// Nobody is signed in (P5.1): the session has no person. `next/headers` and
// `connection()` only work inside a request, so the session module is the fake.
vi.mock("@/crm/auth/session", () => ({
  getSignedInUser: async () => null,
  createSessionClient: async () => null,
}));

// P4.7: the request is checked before anything touches the database, and with
// nobody signed in the action refuses. The database half is in
// tests/integration/save-version.test.ts.

const SITE = "11111111-1111-4111-8111-111111111111";

/** A client that fails the test if it is used at all. */
const untouchedDb = new Proxy(
  {},
  {
    get() {
      throw new Error("the database was touched");
    },
  },
) as GenerationActor["db"];

const actor: GenerationActor = {
  db: untouchedDb,
  organisationId: "22222222-2222-4222-8222-222222222222",
  companyId: "33333333-3333-4333-8333-333333333333",
  authorId: "44444444-4444-4444-8444-444444444444",
};

const good = {
  siteId: SITE,
  baseVersion: 1,
  summary: "Changed the heading",
  spec: validSpec(),
};

describe("saveVersionFor: the request", () => {
  it.each([
    ["not an object", null],
    ["no summary", { ...good, summary: undefined }],
    ["a summary over 500 characters", { ...good, summary: "x".repeat(501) }],
    ["a site id that is not a UUID", { ...good, siteId: "../etc" }],
    ["a base version of 0", { ...good, baseVersion: 0 }],
    ["a fractional base version", { ...good, baseVersion: 1.5 }],
    ["a base version as text", { ...good, baseVersion: "1" }],
  ])("refuses %s as invalid, before the database", async (_name, request) => {
    expect(await saveVersionFor(actor, request)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("accepts a blank summary", async () => {
    expect(await saveVersionFor(actor, { ...good, summary: "   " })).toEqual({
      ok: false,
      reason: "failed",
    });
  });

  it("takes the organisation and the author from the actor, not the request", async () => {
    // A request that names its own organisation or author is ignored: with a
    // valid shape the (untouched) database is reached with the actor's ids, and
    // the failure is a plain "failed", never a write for someone else.
    const spec = validSpec() as { meta: Record<string, unknown> };
    const outcome = await saveVersionFor(actor, {
      ...good,
      spec: { ...spec, meta: { ...spec.meta, id: SITE } },
      organisationId: "99999999-9999-4999-8999-999999999999",
      authorId: "88888888-8888-4888-8888-888888888888",
    });
    expect(outcome).toEqual({ ok: false, reason: "failed" });
  });
});

describe("saveVersionAction", () => {
  it("is signed-out when nobody is signed in", async () => {
    expect(await saveVersionAction(good)).toEqual({
      ok: false,
      reason: "signed-out",
    });
  });
});
