import { describe, expect, it, vi } from "vitest";
vi.mock("@/crm/generation/actor", () => ({
  resolveGenerationActor: vi.fn(async () => null),
}));
import { POST } from "@/app/api/font-upload/route";

describe("font upload route", () => {
  it("rejects cross-origin requests", async () => {
    const request = new Request("http://localhost/api/font-upload", {
      method: "POST",
      headers: { host: "localhost", origin: "https://evil.example" },
    });
    expect((await POST(request)).status).toBe(403);
  });
  it("rejects signed-out requests", async () => {
    const request = new Request("http://localhost/api/font-upload", {
      method: "POST",
      headers: { host: "localhost", origin: "http://localhost" },
    });
    expect((await POST(request)).status).toBe(401);
  });
});
