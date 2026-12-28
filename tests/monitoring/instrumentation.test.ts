import { beforeEach, describe, expect, it, vi } from "vitest";

const reportError = vi.fn(async (...args: unknown[]) => void args);
vi.mock("@/monitoring", () => ({ reportError }));

beforeEach(() => reportError.mockClear());

describe("onRequestError", () => {
  it("reports the error with the route and no headers", async () => {
    const { onRequestError } = await import("@/instrumentation");
    await onRequestError(
      Object.assign(new Error("render failed"), { digest: "d1" }),
      {
        path: "/companies/3f2b8c1e-1111-4222-8333-444455556666?x=1",
        method: "GET",
        headers: { cookie: "secret=1", authorization: "Bearer x" },
      },
      {
        routerKind: "App Router",
        routePath: "/companies/[companyId]",
        routeType: "render",
      },
    );
    expect(reportError).toHaveBeenCalledTimes(1);
    const [err, ctx] = reportError.mock.calls[0] as [Error, unknown];
    expect(err.message).toBe("render failed");
    expect(ctx).toEqual({
      where: "render:/companies/[companyId]",
      path: "/companies/3f2b8c1e-1111-4222-8333-444455556666?x=1",
      digest: "d1",
    });
    expect(JSON.stringify(ctx)).not.toMatch(/cookie|authorization|secret/);
  });
});
