import { describe, expect, it } from "vitest";
import { manageCompany } from "@/crm/portal/company-management";
import type { Viewer } from "@/crm/portal/viewer";
import { fakeSupabase, type FakeResponse } from "../helpers/fake-supabase";

const organisationId = "10000000-0000-4000-8000-000000000001";
const companyId = "10000000-0000-4000-8000-000000000002";
const userId = "10000000-0000-4000-8000-000000000003";
function setup(
  role: Viewer["role"],
  rows: unknown = [{ id: companyId }],
  extra: Record<string, FakeResponse[]> = {},
) {
  const fake = fakeSupabase({
    companies: [{ data: rows, error: null }],
    ...extra,
  });
  return { ...fake, viewer: { db: fake.db, organisationId, userId, role } };
}
describe("company management", () => {
  it("rejects clients and signed-out callers before querying", async () => {
    const { viewer, calls } = setup("client");
    expect(
      (
        await manageCompany(viewer, {
          operation: "delete",
          companyId,
          name: "A",
        })
      ).ok,
    ).toBe(false);
    expect(
      (await manageCompany(null, { operation: "create", name: "A" })).ok,
    ).toBe(false);
    expect(calls).toHaveLength(0);
  });
  it("creates with a trimmed name and session organisation", async () => {
    const { viewer, calls } = setup("admin", { id: companyId });
    expect(
      await manageCompany(viewer, { operation: "create", name: "  A  " }),
    ).toEqual({ ok: true });
    expect(calls[0].ops).toContainEqual({
      method: "insert",
      args: [{ organisation_id: organisationId, name: "A" }],
    });
  });
  it("assigns a team member who creates a company, and removes it if that fails", async () => {
    const ok = setup(
      "team",
      { id: companyId },
      {
        company_assignments: [{ data: null, error: null }],
      },
    );
    expect(
      await manageCompany(ok.viewer, { operation: "create", name: "A" }),
    ).toEqual({ ok: true });
    expect(ok.calls[1].target).toBe("company_assignments");
    expect(ok.calls[1].ops).toContainEqual({
      method: "insert",
      args: [
        {
          organisation_id: organisationId,
          company_id: companyId,
          user_id: userId,
        },
      ],
    });
    const bad = setup(
      "team",
      { id: companyId },
      {
        company_assignments: [{ data: null, error: { message: "no" } }],
        companies: [
          { data: { id: companyId }, error: null },
          { data: null, error: null },
        ],
      },
    );
    expect(
      (await manageCompany(bad.viewer, { operation: "create", name: "A" })).ok,
    ).toBe(false);
    expect(bad.calls.at(-1)?.ops[0].method).toBe("delete");
  });
  it("refuses a team member who is not assigned, before any change", async () => {
    for (const operation of ["rename", "delete", "restore"] as const) {
      const { viewer, calls } = setup("team", [{ id: companyId }], {
        company_assignments: [{ data: null, error: null }],
      });
      const out = await manageCompany(viewer, {
        operation,
        companyId,
        name: "New",
        previousName: "Old",
      });
      expect(out.ok, operation).toBe(false);
      expect(
        calls.map((c) => c.target),
        operation,
      ).toEqual(["company_assignments"]);
    }
  });
  it("rejects blank names without a write", async () => {
    const { viewer, calls } = setup("admin");
    expect(
      (await manageCompany(viewer, { operation: "create", name: "  " })).ok,
    ).toBe(false);
    expect(calls).toHaveLength(0);
  });
  it("makes deletion conditional on organisation, exact name and live state", async () => {
    const { viewer, calls } = setup("team", [], {
      company_assignments: [{ data: { company_id: companyId }, error: null }],
    });
    expect(
      (
        await manageCompany(viewer, {
          operation: "delete",
          companyId,
          name: "Old",
        })
      ).ok,
    ).toBe(false);
    expect(calls[1].ops).toEqual(
      expect.arrayContaining([
        { method: "eq", args: ["organisation_id", organisationId] },
        { method: "eq", args: ["name", "Old"] },
        { method: "is", args: ["archived_at", null] },
      ]),
    );
  });
  it("requires the previous name for renames and archived state for restores", async () => {
    const { viewer, calls } = setup("team", [{ id: companyId }], {
      company_assignments: [
        { data: { company_id: companyId }, error: null },
        { data: { company_id: companyId }, error: null },
      ],
    });
    expect(
      (
        await manageCompany(viewer, {
          operation: "rename",
          companyId,
          name: "New",
        })
      ).ok,
    ).toBe(false);
    expect(
      await manageCompany(viewer, { operation: "restore", companyId }),
    ).toEqual({ ok: true });
    expect(calls.at(-1)?.ops).toContainEqual({
      method: "not",
      args: ["archived_at", "is", null],
    });
  });
});
