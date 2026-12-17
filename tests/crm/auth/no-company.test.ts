import { describe, expect, it } from "vitest";
import { noCompanyFor } from "@/crm/auth/resolve-actor";
import { fakeSupabase, type FakeResponse } from "../../helpers/fake-supabase";

// X.7: a signed-in member with no company to write into is told so, and is
// never told they are not signed in.

const USER = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "a@x.test" };
const ORG = "22222222-2222-4222-8222-222222222222";
const PROJECT = "33333333-3333-4333-8333-333333333333";

const ok = (data: unknown): FakeResponse => ({ data, error: null });
const fail: FakeResponse = { data: null, error: { code: "XX", message: "x" } };
const as = (role: string) => [ok([{ organisation_id: ORG, role }])];

describe("noCompanyFor", () => {
  it.each([
    ["admin", "no_company"],
    ["client", "no_company_client"],
  ])("%s in an organisation with no live company: %s", async (role, code) => {
    const t = fakeSupabase({ memberships: as(role), projects: [ok([])] });
    expect(await noCompanyFor(t.db, USER)).toBe(code);
  });

  it("a team member assigned to no live company may create one", async () => {
    const t = fakeSupabase({
      memberships: as("team"),
      project_assignments: [ok([])],
      projects: [
        ok([{ id: PROJECT, name: "P", created_at: "a", archived_at: null }]),
      ],
    });
    expect(await noCompanyFor(t.db, USER)).toBe("no_company");
  });

  it("is null when there is a company", async () => {
    const t = fakeSupabase({
      memberships: as("admin"),
      projects: [ok([{ id: PROJECT }])],
    });
    expect(await noCompanyFor(t.db, USER)).toBeNull();
  });

  it("is null for a person who belongs to no organisation", async () => {
    const t = fakeSupabase({ memberships: [ok([])] });
    expect(await noCompanyFor(t.db, USER)).toBeNull();
  });

  it("is null when the database cannot be read: that is not 'no company'", async () => {
    expect(
      await noCompanyFor(fakeSupabase({ memberships: [fail] }).db, USER),
    ).toBeNull();
    expect(
      await noCompanyFor(
        fakeSupabase({ memberships: as("admin"), projects: [fail] }).db,
        USER,
      ),
    ).toBeNull();
  });
});
