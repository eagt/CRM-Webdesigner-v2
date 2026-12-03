import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertSafeUrl,
  checkAddress,
  checkedLookup,
  guardedFetch,
  MAX_REDIRECTS,
  pinnedFetch,
  ScrapeError,
} from "@/scrape";
import { fakeResolver, PUBLIC_IP, publicResolver, routeFetch } from "./net";

// P7.8: the importer calls addresses a person typed, and addresses those
// sites link and redirect to. None of them may reach inside our network.
// Every request and every redirect hop is checked: the address's shape, its
// host, and every address its name resolves to. The default fetch also pins
// the connection to the addresses checked (no second DNS answer is trusted).

async function failure(promise: Promise<unknown>): Promise<ScrapeError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ScrapeError) return error;
    throw error;
  }
  throw new Error("expected a ScrapeError");
}

function syncFailure(run: () => unknown): ScrapeError {
  try {
    run();
  } catch (error) {
    if (error instanceof ScrapeError) return error;
    throw error;
  }
  throw new Error("expected a ScrapeError");
}

describe("assertSafeUrl", () => {
  it.each([
    "http://10.0.0.1/",
    "https://192.168.1.1/admin",
    "http://127.0.0.1/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://0/",
    "http://169.254.169.254/latest/meta-data/",
    "http://100.100.100.200/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:a9fe:a9fe]/",
    "http://[fd00::1]/",
    "http://[fe80::1]/",
    "http://localhost/",
    "http://LOCALHOST./",
    "http://app.localhost/",
    "http://intranet/",
    "http://metadata.google.internal/",
    "http://printer.local/",
  ])("refuses %s as unsafe-address", (address) => {
    expect(syncFailure(() => assertSafeUrl(new URL(address))).kind).toBe(
      "unsafe-address",
    );
  });

  it.each([
    "https://example.com:8080/",
    "http://example.com:22/",
    "https://example.com:6379/",
    "http://8.8.8.8:3000/",
  ])("refuses the port of %s (web ports only)", (address) => {
    expect(syncFailure(() => assertSafeUrl(new URL(address))).kind).toBe(
      "unsafe-address",
    );
  });

  it.each([
    "ftp://example.com/",
    "file:///etc/passwd",
    "gopher://example.com/",
  ])("refuses %s as invalid-url", (address) => {
    expect(syncFailure(() => assertSafeUrl(new URL(address))).kind).toBe(
      "invalid-url",
    );
  });

  it("refuses a login in the address", () => {
    expect(
      syncFailure(() => assertSafeUrl(new URL("https://a:b@example.com/")))
        .kind,
    ).toBe("invalid-url");
  });

  it.each([
    "https://example.com/",
    "http://example.com:80/",
    "https://example.com:443/x",
    "http://example.com:443/",
    "https://8.8.8.8/",
    "https://[2606:4700:4700::1111]/",
  ])("lets %s through", (address) => {
    expect(() => assertSafeUrl(new URL(address))).not.toThrow();
  });
});

describe("checkAddress", () => {
  it("does not resolve a public IP address", async () => {
    const dns = fakeResolver({});
    await checkAddress(new URL("https://8.8.8.8/"), dns.resolve);
    expect(dns.calls).toEqual([]);
  });

  it("resolves a name and lets it through when every address is public", async () => {
    const dns = fakeResolver({
      "bakery.example": [PUBLIC_IP, "2606:4700:4700::1111"],
    });
    await checkAddress(new URL("https://bakery.example/"), dns.resolve);
    expect(dns.calls).toEqual(["bakery.example"]);
  });

  it.each([
    ["127.0.0.1"],
    ["10.1.2.3"],
    ["169.254.169.254"],
    ["::1"],
    ["::ffff:127.0.0.1"],
    ["fd00::5"],
    ["0.0.0.0"],
  ])("refuses a public-looking name that resolves to %s", async (ip) => {
    const dns = fakeResolver({ "evil.example": [ip] });
    const error = await failure(
      checkAddress(new URL("https://evil.example/"), dns.resolve),
    );
    expect(error.kind).toBe("unsafe-address");
    expect(error.url).toBe("https://evil.example/");
  });

  it("refuses a name when any one of its addresses is private", async () => {
    const dns = fakeResolver({ "mixed.example": [PUBLIC_IP, "192.168.0.10"] });
    expect(
      (
        await failure(
          checkAddress(new URL("https://mixed.example/"), dns.resolve),
        )
      ).kind,
    ).toBe("unsafe-address");
  });

  it("treats an internal name as unsafe without resolving it", async () => {
    const dns = fakeResolver({ localhost: [PUBLIC_IP] });
    expect(
      (await failure(checkAddress(new URL("http://localhost/"), dns.resolve)))
        .kind,
    ).toBe("unsafe-address");
    expect(dns.calls).toEqual([]);
  });

  it("is a network failure when the name has no address or cannot be resolved", async () => {
    const dns = fakeResolver({
      "gone.example": [],
      "broken.example": Object.assign(new Error("ENOTFOUND"), {
        code: "ENOTFOUND",
      }),
    });
    for (const name of ["gone.example", "broken.example"]) {
      expect(
        (await failure(checkAddress(new URL(`https://${name}/`), dns.resolve)))
          .kind,
      ).toBe("network");
    }
  });

  it("refuses an address the resolver gives that is not an IP", async () => {
    const dns = fakeResolver({ "odd.example": ["not-an-ip"] });
    expect(
      (
        await failure(
          checkAddress(new URL("https://odd.example/"), dns.resolve),
        )
      ).kind,
    ).toBe("unsafe-address");
  });

  it("stops waiting for the resolver when the signal fires", async () => {
    const never = () => new Promise<string[]>(() => {});
    const error = await checkAddress(
      new URL("https://slow.example/"),
      never,
      AbortSignal.timeout(10),
    ).catch((e: unknown) => e);
    expect((error as Error).name).toBe("TimeoutError");
  });
});

describe("guardedFetch", () => {
  it("checks the address before fetching it and never calls an unsafe one", async () => {
    const net = routeFetch({});
    const dns = fakeResolver({ "inside.example": ["10.0.0.7"] });
    const fetch = guardedFetch({ fetch: net.fetch, resolve: dns.resolve });
    for (const address of [
      "http://10.0.0.1/",
      "http://localhost:3000/",
      "https://inside.example/",
    ]) {
      expect((await failure(fetch(address))).kind).toBe("unsafe-address");
    }
    expect(net.calls).toEqual([]);
  });

  it("asks the inner fetch not to follow redirects and gives the address read", async () => {
    const net = routeFetch({
      "https://a.example/": { body: "hello", type: "text/plain" },
    });
    const fetch = guardedFetch({ fetch: net.fetch, resolve: publicResolver });
    const response = await fetch("https://a.example/", { redirect: "follow" });
    expect(await response.text()).toBe("hello");
    expect(response.url).toBe("https://a.example/");
    expect(net.calls[0]!.init?.redirect).toBe("manual");
  });

  it("follows a redirect itself, checking the new host, and reports the final address", async () => {
    const net = routeFetch({
      "http://a.example/": { status: 301, location: "https://www.a.example/" },
      "https://www.a.example/": { status: 302, location: "/home?x=1" },
      "https://www.a.example/home?x=1": { body: "home" },
    });
    const dns = fakeResolver({
      "a.example": [PUBLIC_IP],
      "www.a.example": [PUBLIC_IP],
    });
    const fetch = guardedFetch({ fetch: net.fetch, resolve: dns.resolve });
    const response = await fetch("http://a.example/");
    expect(await response.text()).toBe("home");
    expect(response.url).toBe("https://www.a.example/home?x=1");
    expect(net.calls.map((c) => c.url)).toEqual([
      "http://a.example/",
      "https://www.a.example/",
      "https://www.a.example/home?x=1",
    ]);
    expect(dns.calls).toEqual(["a.example", "www.a.example", "www.a.example"]);
  });

  it.each([301, 302, 303, 307, 308])(
    "refuses a %i redirect to a private address before calling it",
    async (status) => {
      const net = routeFetch({
        "https://a.example/": {
          status,
          location: "http://169.254.169.254/latest/meta-data/",
        },
      });
      const fetch = guardedFetch({ fetch: net.fetch, resolve: publicResolver });
      const error = await failure(fetch("https://a.example/"));
      expect(error.kind).toBe("unsafe-address");
      expect(error.url).toBe("http://169.254.169.254/latest/meta-data/");
      expect(net.calls.map((c) => c.url)).toEqual(["https://a.example/"]);
    },
  );

  it("refuses a redirect to a name that resolves inside the network", async () => {
    const net = routeFetch({
      "https://a.example/": { status: 302, location: "https://db.example/" },
    });
    const dns = fakeResolver({
      "a.example": [PUBLIC_IP],
      "db.example": ["172.16.4.4"],
    });
    const fetch = guardedFetch({ fetch: net.fetch, resolve: dns.resolve });
    expect((await failure(fetch("https://a.example/"))).kind).toBe(
      "unsafe-address",
    );
    expect(net.calls).toHaveLength(1);
  });

  it("checks the name again at every hop (DNS rebinding between hops)", async () => {
    // The first answer is public; the same name then answers 127.0.0.1.
    let answers = 0;
    const flip = async () => (answers++ === 0 ? [PUBLIC_IP] : ["127.0.0.1"]);
    const net = routeFetch({
      "https://rebind.example/": {
        status: 302,
        location: "https://rebind.example/admin",
      },
    });
    const fetch = guardedFetch({ fetch: net.fetch, resolve: flip });
    expect((await failure(fetch("https://rebind.example/"))).kind).toBe(
      "unsafe-address",
    );
    expect(net.calls.map((c) => c.url)).toEqual(["https://rebind.example/"]);
  });

  it("refuses a redirect to a non-web scheme or with a login", async () => {
    const net = routeFetch({
      "https://a.example/ftp": { status: 301, location: "ftp://a.example/" },
      "https://a.example/file": { status: 301, location: "file:///etc/passwd" },
      "https://a.example/login": {
        status: 301,
        location: "https://user:pass@a.example/",
      },
    });
    const fetch = guardedFetch({ fetch: net.fetch, resolve: publicResolver });
    for (const path of ["ftp", "file", "login"]) {
      expect((await failure(fetch(`https://a.example/${path}`))).kind).toBe(
        "invalid-url",
      );
    }
    expect(net.calls).toHaveLength(3);
  });

  it(`follows at most ${MAX_REDIRECTS} redirects`, async () => {
    const routes: Record<
      string,
      { status: number; location: string } | { body: string }
    > = {};
    for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
      routes[`https://a.example/${hop}`] = {
        status: 302,
        location: `/${hop + 1}`,
      };
    }
    routes[`https://a.example/${MAX_REDIRECTS}`] = { body: "end" };
    const fetch = guardedFetch({
      fetch: routeFetch(routes).fetch,
      resolve: publicResolver,
    });
    expect(await (await fetch("https://a.example/0")).text()).toBe("end");

    routes[`https://a.example/${MAX_REDIRECTS}`] = {
      status: 302,
      location: "/again",
    };
    const loop = guardedFetch({
      fetch: routeFetch(routes).fetch,
      resolve: publicResolver,
    });
    expect((await failure(loop("https://a.example/0"))).kind).toBe(
      "too-many-redirects",
    );
  });

  it("returns a redirect status without a Location as it is", async () => {
    const net = routeFetch({ "https://a.example/": { status: 302 } });
    const fetch = guardedFetch({ fetch: net.fetch, resolve: publicResolver });
    expect((await fetch("https://a.example/")).status).toBe(302);
  });

  it("passes the caller's headers and signal to every hop", async () => {
    const net = routeFetch({
      "https://a.example/": { status: 301, location: "/b" },
      "https://a.example/b": { body: "b" },
    });
    const signal = AbortSignal.timeout(5_000);
    const fetch = guardedFetch({ fetch: net.fetch, resolve: publicResolver });
    await fetch("https://a.example/", {
      headers: { "user-agent": "SiteImporter/1.0" },
      signal,
    });
    for (const call of net.calls) {
      expect(new Headers(call.init?.headers).get("user-agent")).toBe(
        "SiteImporter/1.0",
      );
      expect(call.init?.signal).toBe(signal);
    }
  });
});

describe("checkedLookup (the connection's own DNS answer)", () => {
  function lookup(
    resolve: (name: string) => Promise<string[]>,
    options: { all?: boolean; family?: number },
  ) {
    return new Promise<{ error: unknown; address: unknown; family: unknown }>(
      (done) => {
        checkedLookup(resolve)(
          "site.example",
          options,
          (error, address, family) => done({ error, address, family }),
        );
      },
    );
  }

  it("answers with every address when they are all public", async () => {
    const resolve = async () => [PUBLIC_IP, "2606:4700:4700::1111"];
    expect(await lookup(resolve, { all: true })).toEqual({
      error: null,
      address: [
        { address: PUBLIC_IP, family: 4 },
        { address: "2606:4700:4700::1111", family: 6 },
      ],
      family: undefined,
    });
    expect(await lookup(resolve, {})).toEqual({
      error: null,
      address: PUBLIC_IP,
      family: 4,
    });
    expect(await lookup(resolve, { family: 6 })).toMatchObject({
      address: "2606:4700:4700::1111",
      family: 6,
    });
  });

  it("refuses the connection when an answer is private", async () => {
    const { error } = await lookup(async () => [PUBLIC_IP, "10.0.0.1"], {
      all: true,
    });
    expect(error).toBeInstanceOf(ScrapeError);
    expect((error as ScrapeError).kind).toBe("unsafe-address");
  });
});

describe("pinnedFetch (loopback only, no network)", () => {
  let server: Server;
  let port: number;

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("content-type", "text/plain");
      response.end(`hello from ${request.headers.host}`);
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((closed) => server.close(closed));
  });

  it("connects to the address the checked lookup gave, not a second DNS answer", async () => {
    // `pinned.test` exists nowhere; only our resolver knows it. Allowing
    // loopback here proves the connection uses this lookup.
    const fetch = pinnedFetch(
      async () => ["127.0.0.1"],
      () => true,
    );
    const response = await fetch(`http://pinned.test:${port}/`);
    expect(await response.text()).toBe(`hello from pinned.test:${port}`);
  });

  it("refuses to connect when the connection's answer is private (rebinding after the check)", async () => {
    let answers = 0;
    const flip = async () => (answers++ === 0 ? [PUBLIC_IP] : ["127.0.0.1"]);
    const fetch = guardedFetch({ fetch: pinnedFetch(flip), resolve: flip });
    const error = await failure(fetch("http://rebind.test/"));
    expect(error.kind).toBe("unsafe-address");
    expect(error.url).toBe("http://rebind.test/");
    expect(answers).toBe(2);
  });
});
