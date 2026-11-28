import { describe, expect, it, vi } from "vitest";
import type { GenerationActor } from "@/crm/generation/actor";
import {
  compareVersionFor,
  listHistoryFor,
  restoreVersionFor,
} from "@/crm/version-history";
import {
  compareVersionAction,
  listHistoryAction,
  restoreVersionAction,
} from "@/crm/version-history-actions";

// Nobody is signed in (P5.1): the session has no person. `next/headers` and
// `connection()` only work inside a request, so the session module is the fake.
vi.mock("@/crm/auth/session", () => ({
  getSignedInUser: async () => null,
  createSessionClient: async () => null,
}));

// P4.8: requests are checked before anything touches the database, and with
// nobody signed in the actions refuse. The database half is in
// tests/integration/version-history.test.ts.

const SITE = "11111111-1111-4111-8111-111111111111";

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
  projectId: "33333333-3333-4333-8333-333333333333",
  authorId: "44444444-4444-4444-8444-444444444444",
};
const invalid = { ok: false, reason: "invalid" };

describe("version history requests", () => {
  it.each([
    ["no object", null],
    ["not a uuid", { siteId: "x" }],
    ["a cursor of 0", { siteId: SITE, before: 0 }],
    ["a fractional cursor", { siteId: SITE, before: 1.5 }],
  ])("list refuses %s", async (_name, request) => {
    expect(await listHistoryFor(actor, request)).toEqual(invalid);
  });

  it.each([
    ["no version", { siteId: SITE }],
    ["version 0", { siteId: SITE, version: 0 }],
    ["a string version", { siteId: SITE, version: "2" }],
  ])("compare refuses %s", async (_name, request) => {
    expect(await compareVersionFor(actor, request)).toEqual(invalid);
  });

  it.each([
    ["no base", { siteId: SITE, version: 1 }],
    ["base 0", { siteId: SITE, version: 1, baseVersion: 0 }],
    ["no site", { version: 1, baseVersion: 1 }],
  ])("restore refuses %s", async (_name, request) => {
    expect(await restoreVersionFor(actor, request)).toEqual(invalid);
  });
});

describe("version history actions with nobody signed in", () => {
  const out = { ok: false, reason: "signed-out" };
  it("refuse every call", async () => {
    expect(await listHistoryAction({ siteId: SITE })).toEqual(out);
    expect(await compareVersionAction({ siteId: SITE, version: 1 })).toEqual(
      out,
    );
    expect(
      await restoreVersionAction({ siteId: SITE, version: 1, baseVersion: 2 }),
    ).toEqual(out);
  });
});
