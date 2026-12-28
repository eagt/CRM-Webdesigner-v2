import { describe, expect, it, vi } from "vitest";
import {
  DomainHostError,
  domainHostFromEnv,
  manualDomainHost,
  nodeDnsResolver,
  vercelDomainHost,
} from "@/crm/domains/adapters";

// P11.3: the two adapters behind the seams. No network: a fake `fetch` plays
// Vercel's API (shapes from its REST reference) and a fake lookup plays DNS.

type Call = { url: string; method: string; body: unknown; auth: string | null };

function fakeVercel(
  answer: (call: Call) => { status: number; json?: unknown },
): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      auth: headers.get("authorization"),
    };
    calls.push(call);
    const reply = answer(call);
    return new Response(JSON.stringify(reply.json ?? {}), {
      status: reply.status,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetch: impl as typeof fetch, calls };
}

const config = (extra = {}) => ({
  token: "tok_secret",
  projectId: "prj_123",
  ...extra,
});

describe("vercelDomainHost", () => {
  it("adds the domain to the project with the token, then reports its status", async () => {
    const api = fakeVercel((c) => {
      if (c.method === "POST") {
        return {
          status: 200,
          json: {
            name: "www.example.com",
            apexName: "example.com",
            verified: true,
          },
        };
      }
      if (c.url.includes("/v6/domains/")) {
        return {
          status: 200,
          json: {
            misconfigured: true,
            recommendedCNAME: [
              { rank: 2, value: "other.vercel-dns.com." },
              { rank: 1, value: "abc123.vercel-dns-017.com." },
            ],
            recommendedIPv4: [{ rank: 1, value: ["76.76.21.21"] }],
          },
        };
      }
      return {
        status: 200,
        json: {
          name: "www.example.com",
          apexName: "example.com",
          verified: true,
        },
      };
    });
    const host = vercelDomainHost({ ...config(), fetch: api.fetch });
    const status = await host.attach("www.example.com");
    expect(api.calls[0]).toMatchObject({
      method: "POST",
      url: "https://api.vercel.com/v10/projects/prj_123/domains",
      body: { name: "www.example.com" },
      auth: "Bearer tok_secret",
    });
    expect(status).toEqual({
      connected: true,
      pointsHere: false,
      apex: false,
      records: [
        {
          type: "CNAME",
          name: "www.example.com",
          value: "abc123.vercel-dns-017.com",
        },
      ],
    });
  });

  it("gives an A record for an apex domain and says when DNS is right", async () => {
    const api = fakeVercel((c) =>
      c.url.includes("/v6/domains/")
        ? {
            status: 200,
            json: {
              misconfigured: false,
              recommendedCNAME: [{ rank: 1, value: "x.vercel-dns.com." }],
              recommendedIPv4: [{ rank: 1, value: ["76.76.21.21"] }],
            },
          }
        : {
            status: 200,
            json: {
              name: "example.com",
              apexName: "example.com",
              verified: true,
            },
          },
    );
    const status = await vercelDomainHost({
      ...config(),
      fetch: api.fetch,
    }).status("example.com");
    expect(status).toEqual({
      connected: true,
      pointsHere: true,
      apex: true,
      records: [{ type: "A", name: "example.com", value: "76.76.21.21" }],
    });
  });

  it("sends the team id when there is one", async () => {
    const api = fakeVercel(() => ({
      status: 200,
      json: { apexName: "example.com" },
    }));
    await vercelDomainHost({
      ...config({ teamId: "team_9" }),
      fetch: api.fetch,
    }).status("example.com");
    expect(api.calls.every((c) => c.url.includes("teamId=team_9"))).toBe(true);
  });

  it("says not connected when the project does not have the domain", async () => {
    const api = fakeVercel(() => ({
      status: 404,
      json: { error: { code: "not_found" } },
    }));
    const status = await vercelDomainHost({
      ...config(),
      fetch: api.fetch,
    }).status("example.com");
    expect(status).toEqual({ connected: false });
  });

  it("treats a 409 as attached when the project already has the domain", async () => {
    const api = fakeVercel((c) =>
      c.method === "POST"
        ? { status: 409, json: { error: { code: "domain_already_in_use" } } }
        : c.url.includes("/v6/domains/")
          ? {
              status: 200,
              json: {
                misconfigured: true,
                recommendedCNAME: [],
                recommendedIPv4: [],
              },
            }
          : {
              status: 200,
              json: { name: "example.com", apexName: "example.com" },
            },
    );
    const status = await vercelDomainHost({
      ...config(),
      fetch: api.fetch,
    }).attach("example.com");
    expect(status.connected).toBe(true);
  });

  it("refuses a domain that another project holds", async () => {
    const api = fakeVercel((c) =>
      c.method === "POST"
        ? { status: 409, json: { error: { code: "domain_already_in_use" } } }
        : { status: 404, json: {} },
    );
    await expect(
      vercelDomainHost({ ...config(), fetch: api.fetch }).attach("example.com"),
    ).rejects.toMatchObject({ code: "taken-elsewhere" });
  });

  it("detaches, and a domain that is already gone is fine", async () => {
    const api = fakeVercel(() => ({ status: 404, json: {} }));
    await expect(
      vercelDomainHost({ ...config(), fetch: api.fetch }).detach("example.com"),
    ).resolves.toBeUndefined();
    expect(api.calls[0]).toMatchObject({
      method: "DELETE",
      url: "https://api.vercel.com/v9/projects/prj_123/domains/example.com",
    });
  });

  it("reports an outage or a refusal as a typed error without the token", async () => {
    const down = fakeVercel(() => ({ status: 503, json: {} }));
    const err = await vercelDomainHost({ ...config(), fetch: down.fetch })
      .attach("example.com")
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DomainHostError);
    expect((err as DomainHostError).code).toBe("unavailable");
    expect(String((err as Error).message)).not.toContain("tok_secret");

    const denied = fakeVercel(() => ({ status: 403, json: {} }));
    await expect(
      vercelDomainHost({ ...config(), fetch: denied.fetch }).attach(
        "example.com",
      ),
    ).rejects.toMatchObject({ code: "rejected" });
  });

  it("turns a network failure into an unavailable error", async () => {
    const broken = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    await expect(
      vercelDomainHost({ ...config(), fetch: broken }).status("example.com"),
    ).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("domainHostFromEnv", () => {
  it("uses Vercel when the token and project id are both set", () => {
    const api = fakeVercel(() => ({ status: 404 }));
    const host = domainHostFromEnv(
      { VERCEL_DOMAINS_TOKEN: "t", VERCEL_PROJECT_ID: "p" },
      api.fetch,
    );
    expect(host).not.toBe(manualDomainHost);
  });
  it.each([
    {},
    { VERCEL_DOMAINS_TOKEN: "t" },
    { VERCEL_PROJECT_ID: "p" },
    { VERCEL_DOMAINS_TOKEN: " ", VERCEL_PROJECT_ID: "p" },
  ])("falls back to the manual host for %j", (env) => {
    expect(domainHostFromEnv(env)).toBe(manualDomainHost);
  });
});

describe("manualDomainHost", () => {
  it("is never connected and attaching does nothing", async () => {
    expect(await manualDomainHost.attach("example.com")).toEqual({
      connected: false,
    });
    expect(await manualDomainHost.status("example.com")).toEqual({
      connected: false,
    });
    await expect(
      manualDomainHost.detach("example.com"),
    ).resolves.toBeUndefined();
  });
});

describe("nodeDnsResolver", () => {
  it("joins the chunks of each TXT value", async () => {
    const lookup = vi.fn().mockResolvedValue([["web", "designer"], ["other"]]);
    expect(
      await nodeDnsResolver(lookup).txt("_webdesigner.example.com"),
    ).toEqual(["webdesigner", "other"]);
    expect(lookup).toHaveBeenCalledWith("_webdesigner.example.com");
  });
  it.each(["ENOTFOUND", "ENODATA"])("answers nothing for %s", async (code) => {
    const lookup = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("x"), { code }));
    expect(await nodeDnsResolver(lookup).txt("a.example.com")).toEqual([]);
  });
  it("lets any other failure through, so an outage is not 'not found'", async () => {
    const lookup = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("x"), { code: "ESERVFAIL" }));
    await expect(
      nodeDnsResolver(lookup).txt("a.example.com"),
    ).rejects.toThrow();
  });
});
