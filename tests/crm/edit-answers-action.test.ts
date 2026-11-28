import { describe, expect, it, vi } from "vitest";

// P4.11: the server actions answer "signed-out" and touch nothing when the
// actor seam finds nobody (the real app today), .
vi.mock("@/crm/generation/actor", () => ({
  resolveGenerationActor: vi.fn(async () => null),
}));

describe("edit-answers actions", () => {
  it("answer signed-out for everyone while the seam returns null", async () => {
    const { readAnswersAction, saveAnswersAction } =
      await import("@/crm/edit-answers-action");
    expect(await readAnswersAction({ siteId: "x" })).toEqual({
      ok: false,
      reason: "signed-out",
    });
    expect(await saveAnswersAction({})).toEqual({
      ok: false,
      reason: "signed-out",
    });
  });

  it("refuses a malformed request before reaching the database", async () => {
    const { saveAnswersFor } = await import("@/crm/edit-answers");
    const outcome = await saveAnswersFor(
      // A database that is never reached: the request is refused first.
      { db: {} as never, organisationId: "o", projectId: "p", authorId: "a" },
      { nope: true },
    );
    expect(outcome).toEqual({ ok: false, reason: "invalid" });
  });
});
