import { beforeEach, describe, expect, it, vi } from "vitest";
import { actorForCompany } from "@/crm/generation/company-actor";
import { fakeSupabase } from "../helpers/fake-supabase";

const permission = vi.hoisted(() => vi.fn());
vi.mock("@/crm/generation/permission", () => ({ mayStartWriting: permission }));
const ORG = "11111111-1111-4111-8111-111111111111";
const PROJECT = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const USER = "44444444-4444-4444-8444-444444444444";
beforeEach(() => permission.mockReset());

describe("actorForCompany", () => {
  it("uses the selected company after checking the live company and permission", async () => {
    const fake = fakeSupabase({
      projects: [{ data: { id: PROJECT }, error: null }],
    });
    permission.mockResolvedValue(true);
    const actor = {
      db: fake.db,
      organisationId: ORG,
      projectId: OTHER,
      authorId: USER,
    };
    expect(await actorForCompany(actor, PROJECT)).toEqual({
      ...actor,
      projectId: PROJECT,
    });
    expect(fake.calls[0].ops).toEqual(
      expect.arrayContaining([
        { method: "eq", args: ["id", PROJECT] },
        { method: "eq", args: ["organisation_id", ORG] },
        { method: "is", args: ["archived_at", null] },
      ]),
    );
    expect(permission).toHaveBeenCalledWith(fake.db, {
      organisationId: ORG,
      projectId: PROJECT,
      userId: USER,
    });
  });
  it("refuses missing, archived, foreign or unassigned companies", async () => {
    expect(await actorForCompany(null, PROJECT)).toBeNull();
    const fake = fakeSupabase({
      projects: [
        { data: null, error: null },
        { data: { id: PROJECT }, error: null },
      ],
    });
    const actor = {
      db: fake.db,
      organisationId: ORG,
      projectId: OTHER,
      authorId: USER,
    };
    expect(await actorForCompany(actor, "invalid")).toBeNull();
    expect(await actorForCompany(actor, PROJECT)).toBeNull();
    permission.mockResolvedValue(false);
    expect(await actorForCompany(actor, PROJECT)).toBeNull();
  });
});
