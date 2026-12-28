import { beforeEach, describe, expect, it, vi } from "vitest";

const reportError = vi.fn(async (...args: unknown[]) => void args);
vi.mock("@/monitoring", () => ({ reportError }));
vi.mock("@/crm/public-site", () => ({
  createPublicClient: () => ({}),
  loadPublishedSite: async () => {
    throw new Error("database down for a@b.com");
  },
  lookupFromRequest: () => ({ by: "id", siteId: "x" }),
  liveHostFor: async () => null,
  siteUrlFor: () => null,
  PUBLIC_SITE_BASE: "/live",
  publicHeaders: () => ({}),
  publicRedirect: () => null,
  publicSiteUrl: () => null,
  publicSitesEnabled: () => true,
  servePublicPage: () => null,
  servePublicSeo: () => null,
  slugFromSegments: () => "",
}));
vi.mock("@/renderer/section-css", () => ({ readSectionCss: () => "" }));

beforeEach(() => reportError.mockClear());

describe("/live route, database outage", () => {
  it("answers 503 with no-store and reports the error", async () => {
    const { default: handler } =
      await import("@/pages/api/live/[siteId]/[[...slug]]");
    const headers: Record<string, string> = {};
    let status = 0;
    const res = {
      setHeader: (k: string, v: string) => (headers[k] = v),
      status(n: number) {
        status = n;
        return this;
      },
      send() {},
    };
    await handler(
      { method: "GET", query: { siteId: "x" } } as never,
      res as never,
    );
    expect(status).toBe(503);
    expect(headers["Cache-Control"]).toBe("no-store");
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError.mock.calls[0][1]).toMatchObject({
      where: "live:load-published-site",
    });
  });
});
