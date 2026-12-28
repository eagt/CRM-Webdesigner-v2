import { describe, expect, it, vi } from "vitest";
import type { GenerationActor } from "@/crm/generation/actor";
import { reviewFacts, reviewNoteFor } from "@/crm/publish-review";

// P11.1: what the publish panel knows about the review of a site. The rows are
// `review_events` of the site, newest first; the database half is read-only.

vi.mock("@/crm/auth/session", () => ({
  getSignedInUser: async () => null,
  createSessionClient: async () => null,
}));

const SITE = "11111111-1111-4111-8111-111111111111";
const row = (version: number, kind: string) => ({ version, kind });

describe("reviewFacts", () => {
  it("is empty when review was never used", () => {
    expect(reviewFacts([], 3)).toEqual({
      approvedVersion: null,
      changesRequested: false,
    });
  });
  it("takes the newest approved version, whichever step is last", () => {
    expect(
      reviewFacts(
        [row(4, "requested"), row(2, "approved"), row(1, "approved")],
        4,
      ),
    ).toEqual({ approvedVersion: 2, changesRequested: false });
  });
  it("sees changes asked for on this version only", () => {
    expect(reviewFacts([row(3, "changes_requested")], 3).changesRequested).toBe(
      true,
    );
    expect(reviewFacts([row(2, "changes_requested")], 3).changesRequested).toBe(
      false,
    );
  });
  it("lets a later answer on the same version win", () => {
    expect(
      reviewFacts([row(3, "approved"), row(3, "changes_requested")], 3)
        .changesRequested,
    ).toBe(false);
  });
});

describe("reviewNoteFor", () => {
  const actor = (db: unknown): GenerationActor => ({
    db: db as GenerationActor["db"],
    organisationId: "22222222-2222-4222-8222-222222222222",
    companyId: "33333333-3333-4333-8333-333333333333",
    authorId: "44444444-4444-4444-8444-444444444444",
  });
  it("refuses a request that is not a site and a version, before the database", async () => {
    const db = new Proxy(
      {},
      {
        get: () => {
          throw new Error("touched");
        },
      },
    );
    expect(await reviewNoteFor(actor(db), { siteId: "x", version: 1 })).toEqual(
      {
        ok: false,
        reason: "invalid",
      },
    );
    expect(
      await reviewNoteFor(actor(db), { siteId: SITE, version: 0 }),
    ).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
});
