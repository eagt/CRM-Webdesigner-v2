import { beforeEach, describe, expect, it, vi } from "vitest";

// X.20: after a font upload succeeds, the route schedules one sweep for the
// uploader's own organisation, after the response. A refused upload never does.

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  sweep: vi.fn(),
  after: vi.fn(),
}));
vi.mock("@/crm/generation/actor", () => ({
  resolveGenerationActor: vi.fn(async () => ({
    db: { marker: "db" },
    organisationId: "org-1",
    companyId: "co-1",
    authorId: "u-1",
  })),
}));
vi.mock("@/crm/font-upload", () => ({ uploadFontFor: mocks.upload }));
vi.mock("@/crm/font-cleanup", () => ({ sweepOrphanedFonts: mocks.sweep }));
vi.mock("next/server", () => ({ after: mocks.after }));
import { POST } from "@/app/api/font-upload/route";

function post() {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(60)], "a.woff2"));
  form.set("siteId", "s");
  form.set("licenceNote", "ok");
  form.set("licenceConfirmed", "true");
  return new Request("http://localhost/api/font-upload", {
    method: "POST",
    headers: { host: "localhost", origin: "http://localhost" },
    body: form,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54621";
  mocks.sweep.mockResolvedValue({ deleted: [], kept: 0 });
  mocks.after.mockImplementation((run: () => Promise<void>) => run());
});

describe("font upload route cleanup", () => {
  it("schedules a sweep for the uploader's organisation after a good upload", async () => {
    mocks.upload.mockResolvedValue({
      ok: true,
      file: { path: "p", url: "u", licenceNote: "ok" },
    });
    expect((await POST(post())).status).toBe(200);
    expect(mocks.after).toHaveBeenCalledTimes(1);
    expect(mocks.sweep).toHaveBeenCalledWith({ marker: "db" }, "org-1");
  });

  it("does not sweep after a refused upload", async () => {
    mocks.upload.mockResolvedValue({ ok: false });
    expect((await POST(post())).status).toBe(400);
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("still answers when the sweep fails", async () => {
    mocks.upload.mockResolvedValue({
      ok: true,
      file: { path: "p", url: "u", licenceNote: "ok" },
    });
    mocks.sweep.mockRejectedValue(new Error("boom"));
    expect((await POST(post())).status).toBe(200);
  });
});
