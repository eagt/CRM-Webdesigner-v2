import { describe, expect, it, vi } from "vitest";
import { isPublicIp } from "@/spec";
import {
  importNetwork,
  TEST_SITE_SERVER_ENV,
  TEST_SITE_URL_HEADER,
} from "@/crm/site-import/network";

// P7.10: the importer's network. In the app it is the guarded, pinned fetch
// of P7.8 (nothing passed in). The e2e run serves its fixture site on this
// machine and sets IMPORT_TEST_SITE_SERVER; only then are the requests sent
// there instead, with a fake resolver, so the guard's checks still run in
// full: a private address typed into the e2e is still refused.

describe("importNetwork", () => {
  it("passes nothing in the app: the guarded, pinned fetch and the machine's DNS", () => {
    expect(importNetwork({})).toEqual({});
  });

  it("is never on at Vercel, whatever the variable says", () => {
    expect(
      importNetwork({
        [TEST_SITE_SERVER_ENV]: "http://127.0.0.1:3190",
        VERCEL: "1",
      }),
    ).toEqual({});
  });

  it("accepts only a plain http server on this machine", () => {
    for (const server of [
      "https://127.0.0.1:3190",
      "http://example.com:3190",
      "http://10.0.0.5:3190",
      "not an address",
    ]) {
      expect(importNetwork({ [TEST_SITE_SERVER_ENV]: server })).toEqual({});
    }
  });

  it("sends each request to the test server, saying which address it was for", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        calls.push({ url: String(input), init });
        return new Response("ok");
      });
    try {
      const network = importNetwork({
        [TEST_SITE_SERVER_ENV]: "http://127.0.0.1:3190",
      });
      expect(network.fetch).toBeDefined();
      expect(network.resolve).toBeDefined();
      await network.fetch!("https://www.fennel.example/menu?x=1", {
        redirect: "manual",
        headers: { "user-agent": "SiteImporter/1.0" },
      });
      expect(calls).toHaveLength(1);
      expect(calls[0]!.url).toBe("http://127.0.0.1:3190/menu?x=1");
      const headers = new Headers(calls[0]!.init?.headers);
      expect(headers.get(TEST_SITE_URL_HEADER)).toBe(
        "https://www.fennel.example/menu?x=1",
      );
      expect(headers.get("user-agent")).toBe("SiteImporter/1.0");
      expect(calls[0]!.init?.redirect).toBe("manual");
    } finally {
      spy.mockRestore();
    }
  });

  it("resolves every name to one public address, so the guard's checks run as for a real site", async () => {
    const network = importNetwork({
      [TEST_SITE_SERVER_ENV]: "http://localhost:3190",
    });
    const addresses = await network.resolve!("www.fennel.example");
    expect(addresses).toHaveLength(1);
    expect(addresses.every(isPublicIp)).toBe(true);
  });
});
