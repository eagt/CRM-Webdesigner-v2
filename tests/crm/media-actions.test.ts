import { beforeEach, describe, expect, it, vi } from "vitest";

// X.3b: the action hands the target of the upload to the server check
// unchanged, and asks for nothing when nobody is signed in.

const resolveGenerationActor = vi.fn();
const prepareUploads = vi.fn();
vi.mock("@/crm/generation/actor", () => ({
  resolveGenerationActor: () => resolveGenerationActor(),
}));
vi.mock("@/crm/media/uploads", () => ({
  prepareUploads: (...args: unknown[]) => prepareUploads(...args),
}));

const { prepareMediaUploadAction } = await import("@/crm/media/actions");

const actor = { organisationId: "o", projectId: "p", authorId: "u" };
const request = {
  kind: "image" as const,
  files: [{ name: "a.png", size: 1, type: "image/png" }],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://storage.test");
  resolveGenerationActor.mockResolvedValue(actor);
  prepareUploads.mockResolvedValue({ ok: false, reason: "failed" });
});

describe("prepareMediaUploadAction", () => {
  it.each([
    ["a site", { siteId: "s" }],
    ["a project", { projectId: "p2" }],
    ["the person's own project", null],
  ])("passes %s to the server check", async (_label, target) => {
    await prepareMediaUploadAction(target, request);
    expect(prepareUploads).toHaveBeenCalledWith(
      actor,
      target,
      request,
      "http://storage.test",
    );
  });

  it("asks for nothing when signed out", async () => {
    resolveGenerationActor.mockResolvedValue(null);
    expect(await prepareMediaUploadAction(null, request)).toEqual({
      ok: false,
      reason: "signed-out",
    });
    expect(prepareUploads).not.toHaveBeenCalled();
  });
});
