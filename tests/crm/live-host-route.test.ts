import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SiteSpec } from "@/spec";

// P11.3: a site served at the root of its own verified host (`/api/live-host`,
// reached by a rewrite on the Host header), and the id route naming the live
// host as its canonical address. Database and reporting are mocked; the
// serving code is the real one.

const SITE = "5b0e6f1a-3c1d-4a53-9d0a-0f3a8f4f7a11";
const studio = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
) as SiteSpec;
studio.redirects = [{ from: "/old-services", to: "/services" }];

const mocks = vi.hoisted(() => ({
  reportError: vi.fn(async (...args: unknown[]) => void args),
  load: vi.fn(),
  liveHost: vi.fn(),
}));
vi.mock("@/monitoring", () => ({ reportError: mocks.reportError }));
vi.mock("@/crm/public-site", async (importActual) => ({
  ...(await importActual<typeof import("@/crm/public-site")>()),
  createPublicClient: () => ({}),
  loadPublishedSite: mocks.load,
  liveHostFor: mocks.liveHost,
}));
vi.mock("@/renderer/section-css", () => ({ readSectionCss: () => ["a{}"] }));

type Reply = { status: number; headers: Record<string, string>; body: string };
async function call(
  route: "host" | "id",
  req: { host?: string; slug?: string[]; method?: string; url?: string },
): Promise<Reply> {
  const { default: handler } =
    route === "host"
      ? await import("@/pages/api/live-host/[[...slug]]")
      : await import("@/pages/api/live/[siteId]/[[...slug]]");
  const reply: Reply = { status: 0, headers: {}, body: "" };
  const res = {
    setHeader: (k: string, v: string) => (reply.headers[k] = v),
    status(n: number) {
      reply.status = n;
      return this;
    },
    send(body: string) {
      reply.body = body;
    },
  };
  await handler(
    {
      method: req.method ?? "GET",
      url: req.url ?? `/${(req.slug ?? []).join("/")}`,
      headers: req.host === undefined ? {} : { host: req.host },
      query: { slug: req.slug, siteId: SITE },
    } as never,
    res as never,
  );
  return reply;
}

beforeEach(() => {
  vi.stubEnv("PUBLIC_SITES_ENABLED", "true");
  vi.stubEnv("APP_URL", "https://app.example");
  mocks.reportError.mockClear();
  mocks.load.mockReset();
  mocks.liveHost.mockReset();
  mocks.load.mockResolvedValue({ siteId: SITE, version: 2, spec: studio });
  mocks.liveHost.mockResolvedValue(null);
});

describe("a site at the root of its host", () => {
  it("serves the home page with the host as its canonical address and links from the root", async () => {
    const out = await call("host", { host: "WWW.Client.example:3000" });
    expect(mocks.load).toHaveBeenCalledWith(expect.anything(), {
      by: "host",
      host: "www.client.example",
    });
    expect(out.status).toBe(200);
    expect(out.headers["Content-Type"]).toContain("text/html");
    expect(out.headers["Cache-Control"]).toContain("s-maxage=30");
    expect(out.body).toContain(
      '<link rel="canonical" href="https://www.client.example"/>',
    );
    expect(out.body).toContain('href="/services"');
    expect(out.body).not.toContain(`/live/${SITE}`);
  });
  it("reads the page from the address asked for, not from the router's slug", async () => {
    // Next 16 fills `slug` with the rewrite's own path for `/`.
    const home = await call("host", {
      host: "a.client.example",
      slug: ["api", "live-host"],
      url: "/?utm=1",
    });
    expect(home.status).toBe(200);
    const inner = await call("host", {
      host: "a.client.example",
      slug: ["api", "live-host"],
      url: "/services/",
    });
    expect(inner.status).toBe(200);
    expect(inner.body).toContain("Services");
    const unsafe = await call("host", {
      host: "a.client.example",
      url: "/%2e%2e/etc",
    });
    expect(unsafe.status).toBe(404);
  });
  it("serves an inner page, and 404s one the site does not have", async () => {
    expect(
      (await call("host", { host: "a.client.example", slug: ["services"] }))
        .status,
    ).toBe(200);
    const missing = await call("host", {
      host: "a.client.example",
      slug: ["nope"],
    });
    expect(missing.status).toBe(404);
    expect(missing.headers["Cache-Control"]).toBe("no-store");
  });
  it("serves sitemap.xml and robots.txt at the root of the host", async () => {
    const sitemap = await call("host", {
      host: "a.client.example",
      slug: ["sitemap.xml"],
    });
    expect(sitemap.headers["Content-Type"]).toContain("application/xml");
    expect(sitemap.body).toContain(
      "<loc>https://a.client.example/services</loc>",
    );
    const robots = await call("host", {
      host: "a.client.example",
      slug: ["robots.txt"],
    });
    expect(robots.body).toContain(
      "Sitemap: https://a.client.example/sitemap.xml",
    );
  });
  it("applies the site's redirects under the root", async () => {
    const out = await call("host", {
      host: "a.client.example",
      slug: ["old-services"],
    });
    expect(out.status).toBe(301);
    expect(out.headers.Location).toBe("/services");
  });
  it("is a plain 404 for a host that has not proved control", async () => {
    mocks.load.mockResolvedValue(null);
    const out = await call("host", { host: "nobody.example" });
    expect(out.status).toBe(404);
    expect(out.headers["Cache-Control"]).toBe("no-store");
  });
  it("is a 404 with no database use when there is no usable Host header", async () => {
    for (const host of [undefined, "", "localhost", "203.0.113.7", "a b.com"]) {
      expect((await call("host", { host })).status).toBe(404);
    }
    expect(mocks.load).not.toHaveBeenCalled();
  });
  it("is a 404 when public sites are switched off", async () => {
    vi.stubEnv("PUBLIC_SITES_ENABLED", "");
    expect((await call("host", { host: "a.client.example" })).status).toBe(404);
    expect(mocks.load).not.toHaveBeenCalled();
  });
  it("answers 405 to anything but GET and HEAD", async () => {
    expect(
      (await call("host", { host: "a.client.example", method: "POST" })).status,
    ).toBe(405);
  });
  it("answers 503, never cached, and reports a database outage", async () => {
    mocks.load.mockRejectedValue(new Error("down"));
    const out = await call("host", { host: "a.client.example" });
    expect(out.status).toBe(503);
    expect(out.headers["Cache-Control"]).toBe("no-store");
    expect(mocks.reportError).toHaveBeenCalledWith(expect.any(Error), {
      where: "live:load-published-site",
      path: "/live-host",
    });
  });
});

describe("the id address when the site has a live domain", () => {
  it("names the domain as the canonical address", async () => {
    mocks.liveHost.mockResolvedValue("www.client.example");
    const out = await call("id", {});
    expect(out.body).toContain(
      '<link rel="canonical" href="https://www.client.example"/>',
    );
    // Still served under /live/<id>: the links stay on this address.
    expect(out.body).toContain(`/live/${SITE}`);
  });
  it("keeps our own address when there is no live domain", async () => {
    const out = await call("id", {});
    expect(out.body).toContain(
      `<link rel="canonical" href="https://app.example/live/${SITE}"/>`,
    );
  });
  it("keeps serving, and reports, when the live host cannot be read", async () => {
    mocks.liveHost.mockRejectedValue(new Error("down"));
    const out = await call("id", {});
    expect(out.status).toBe(200);
    expect(out.body).toContain(`https://app.example/live/${SITE}`);
    expect(mocks.reportError).toHaveBeenCalledWith(expect.any(Error), {
      where: "live:live-host",
      path: "/live/:id",
    });
  });
});
