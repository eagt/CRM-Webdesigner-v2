import { describe, expect, it } from "vitest";
import { ExternalNetworkError } from "./no-network";

describe("network guard", () => {
  it("blocks fetch to the Claude API", async () => {
    await expect(
      fetch("https://api.anthropic.com/v1/messages", { method: "POST" }),
    ).rejects.toBeInstanceOf(ExternalNetworkError);
  });

  it("blocks fetch to any external site (scraper targets)", async () => {
    await expect(fetch("https://example.com/")).rejects.toBeInstanceOf(
      ExternalNetworkError,
    );
  });

  it("blocks node:https requests", async () => {
    const https = await import("node:https");
    expect(() => https.request("https://example.com/")).toThrow(
      ExternalNetworkError,
    );
  });

  it("does not block localhost (local Supabase stays reachable)", async () => {
    // Port 1 refuses the connection; the point is that it is not the guard.
    const err = await fetch("http://127.0.0.1:1/").catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(ExternalNetworkError);
  });
});
