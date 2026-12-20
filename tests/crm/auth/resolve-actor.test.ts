import { describe, expect, it } from "vitest";
import { actorFor } from "@/crm/auth/resolve-actor";
import { fakeSupabase, type FakeResponse } from "../../helpers/fake-supabase";

// P5.1: who a signed-in person is, to the server: their own organisation and
// its company, never anything from the request.

const USER = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "a@x.test" };
const ORG = "22222222-2222-4222-8222-222222222222";
const COMPANY = "33333333-3333-4333-8333-333333333333";

const ok = (data: unknown): FakeResponse => ({ data, error: null });
const fail: FakeResponse = { data: null, error: { code: "XX", message: "x" } };

describe("actorFor", () => {
  it("a team member's company is the oldest live one they are assigned to (P5.10)", async () => {
    const other = "44444444-4444-4444-8444-444444444444";
    const t = fakeSupabase({
      memberships: [ok([{ organisation_id: ORG, role: "team" }])],
      company_assignments: [ok([{ company_id: COMPANY, created_at: "x" }])],
      companies: [
        ok([
          { id: other, name: "Not mine", created_at: "a", archived_at: null },
          { id: COMPANY, name: "Mine", created_at: "b", archived_at: null },
        ]),
      ],
    });
    expect(await actorFor(t.db, USER)).toMatchObject({ companyId: COMPANY });
  });

  it("a team member assigned to nothing has no actor, so nothing can be written", async () => {
    const t = fakeSupabase({
      memberships: [ok([{ organisation_id: ORG, role: "team" }])],
      company_assignments: [ok([])],
      companies: [
        ok([{ id: COMPANY, name: "P", created_at: "a", archived_at: null }]),
      ],
    });
    expect(await actorFor(t.db, USER)).toBeNull();
  });

  it("is the person's organisation and its company, with the person as author", async () => {
    const t = fakeSupabase({
      memberships: [ok([{ organisation_id: ORG, role: "admin" }])],
      companies: [ok([{ id: COMPANY }])],
    });
    expect(await actorFor(t.db, USER)).toEqual({
      db: t.db,
      organisationId: ORG,
      companyId: COMPANY,
      authorId: USER.id,
    });
    // Both reads are filtered by what was asked: the user, then the organisation.
    expect(t.calls[0].ops.find((o) => o.method === "eq")?.args).toEqual([
      "user_id",
      USER.id,
    ]);
    expect(t.calls[1].ops.find((o) => o.method === "eq")?.args).toEqual([
      "organisation_id",
      ORG,
    ]);
  });

  it("is null for a person who belongs to no organisation, and reads no company", async () => {
    const t = fakeSupabase({ memberships: [ok([])] });
    expect(await actorFor(t.db, USER)).toBeNull();
    expect(t.calls).toHaveLength(1);
  });

  it("is null when the organisation has no company yet", async () => {
    const t = fakeSupabase({
      memberships: [ok([{ organisation_id: ORG, role: "admin" }])],
      companies: [ok([])],
    });
    expect(await actorFor(t.db, USER)).toBeNull();
  });

  it("is null for a role the database should not hold", async () => {
    const t = fakeSupabase({
      memberships: [ok([{ organisation_id: ORG, role: "superuser" }])],
    });
    expect(await actorFor(t.db, USER)).toBeNull();
  });

  it("is null, and does not throw, when the database cannot be read", async () => {
    expect(
      await actorFor(fakeSupabase({ memberships: [fail] }).db, USER),
    ).toBeNull();
    expect(
      await actorFor(
        fakeSupabase({
          memberships: [ok([{ organisation_id: ORG, role: "admin" }])],
          companies: [fail],
        }).db,
        USER,
      ),
    ).toBeNull();
  });
});
