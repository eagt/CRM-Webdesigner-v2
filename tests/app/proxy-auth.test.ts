import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { proxy, config } from "@/proxy";

// P5.1: the proxy sends everyone who is not signed in away from the signed-in
// screens, keeps the place they were going in `next`, and leaves the /dev
// previews to their own switch.

const refreshSession = vi.hoisted(() => vi.fn());
vi.mock("@/crm/auth/proxy-session", () => ({ refreshSession }));

const run = (path: string) =>
  proxy(new NextRequest(`http://localhost:3100${path}`));

const PROTECTED = [
  "/questionnaire",
  "/sites/11111111-1111-4111-8111-111111111111/editor",
  "/sites/x/answers",
  "/invite",
  "/admin",
  "/companies",
  "/companies/11111111-1111-4111-8111-111111111111",
  "/companies/11111111-1111-4111-8111-111111111111/questionnaire",
  "/admin/people/33333333-3333-4333-8333-333333333333",
  "/admin/ai",
  "/account",
  "/auth/set-password",
];

beforeEach(() => {
  refreshSession.mockReset();
  vi.stubEnv("ENABLE_DEV_PREVIEWS", "");
});

describe("the proxy in front of the signed-in screens", () => {
  it("redirects a visitor to sign-in, with where they were going", async () => {
    refreshSession.mockResolvedValue({ response: null, signedIn: false });
    for (const path of PROTECTED) {
      const response = await run(path);
      expect(response.status, path).toBe(307);
      const target = new URL(response.headers.get("location") ?? "");
      expect(target.pathname, path).toBe("/sign-in");
      expect(target.searchParams.get("next"), path).toBe(path);
    }
  });

  it("keeps the query string in `next`", async () => {
    refreshSession.mockResolvedValue({ response: null, signedIn: false });
    const response = await run("/account?password=saved");
    const target = new URL(response.headers.get("location") ?? "");
    expect(target.searchParams.get("next")).toBe("/account?password=saved");
  });

  it("sends back the response that carries the renewed session for a signed-in person", async () => {
    const renewed = new Response(null, { status: 200 });
    refreshSession.mockResolvedValue({ response: renewed, signedIn: true });
    for (const path of PROTECTED) {
      expect(await run(path), path).toBe(renewed);
    }
  });

  it("covers every signed-in address in its matcher, and not the sign-in page or the invitation link", () => {
    const covered = (path: string) =>
      config.matcher.some((pattern) => {
        const base = pattern.replace("/:path*", "");
        return path === base || path.startsWith(`${base}/`);
      });
    for (const path of PROTECTED) expect(covered(path), path).toBe(true);
    for (const path of ["/sign-in", "/auth/accept", "/"]) {
      expect(covered(path), path).toBe(false);
    }
  });

  it("never asks about a session for a /dev preview", async () => {
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
    const response = await run("/dev/questionnaire");
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(refreshSession).not.toHaveBeenCalled();
  });
});
