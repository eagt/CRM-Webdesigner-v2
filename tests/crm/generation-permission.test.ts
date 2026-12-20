import { expect, it } from "vitest";
import { mayStartWriting } from "@/crm/generation/permission";
import { fakeSupabase } from "../helpers/fake-supabase";

it("refuses an archived or inaccessible company before checking its grants", async () => {
  const fake = fakeSupabase({ companies: [{ data: null, error: null }] });
  expect(
    await mayStartWriting(fake.db, {
      organisationId: "10000000-0000-4000-8000-000000000001",
      companyId: "10000000-0000-4000-8000-000000000002",
      userId: "10000000-0000-4000-8000-000000000003",
    }),
  ).toBe(false);
  expect(fake.calls).toHaveLength(1);
  expect(fake.calls[0].ops).toContainEqual({
    method: "is",
    args: ["archived_at", null],
  });
});

it("refuses an archived site before checking grants or starting work", async () => {
  const fake = fakeSupabase({
    companies: [{ data: { id: "company" }, error: null }],
    sites: [{ data: null, error: null }],
  });
  expect(
    await mayStartWriting(fake.db, {
      organisationId: "10000000-0000-4000-8000-000000000001",
      companyId: "10000000-0000-4000-8000-000000000002",
      userId: "10000000-0000-4000-8000-000000000003",
      siteId: "10000000-0000-4000-8000-000000000004",
    }),
  ).toBe(false);
  expect(fake.calls[1].ops).toContainEqual({
    method: "is",
    args: ["archived_at", null],
  });
});
