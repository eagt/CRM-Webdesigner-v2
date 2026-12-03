import { describe, expect, it } from "vitest";
import {
  crawlSite,
  createFetchScraper,
  extractPage,
  fetchRobots,
  ScrapeError,
  SCRAPER_USER_AGENT,
  type Scraper,
} from "@/scrape";
import { fakeResolver, publicResolver } from "./net";

// P7.1: the URL scraper. Plain fetch and an HTML parser on our own server (no
// paid service, no account), behind the `Scraper` interface. No test touches
// the network: every request goes to a fake `fetch`.

type Routes = Record<
  string,
  { status?: number; type?: string; body: string; location?: string } | Error
>;

function fakeFetch(routes: Routes) {
  const calls: { url: string; headers: Headers; redirect?: RequestRedirect }[] =
    [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({
      url,
      headers: new Headers(init?.headers),
      ...(init?.redirect ? { redirect: init.redirect } : {}),
    });
    const route = routes[url];
    if (route instanceof Error) throw route;
    if (!route) return new Response("not found", { status: 404 });
    const headers = new Headers({
      "content-type": route.type ?? "text/html; charset=utf-8",
    });
    if (route.location) headers.set("location", route.location);
    return new Response(route.body, {
      status: route.status ?? 200,
      headers,
    });
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

const page = (body: string, head = "<title>Home</title>") =>
  `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

describe("extractPage", () => {
  it("reads the title, the visible text, the links and the pictures, with addresses made absolute", () => {
    const html = page(
      `<header><nav><a href="/about">About</a> <a href="services#top">Services</a></nav></header>
       <main><h1>Fresh   bread</h1><p>Every <b>morning</b>.</p>
       <img src="/img/loaf.jpg" alt="A loaf"><img src="https://cdn.example.org/x.png">
       <script>var hidden = 1;</script><style>p{}</style>
       <a href="mailto:hi@example.com">Mail</a><a href="https://other.example.org/">Elsewhere</a>
       <a href="/about">About again</a></main>`,
    );
    const result = extractPage(html, "https://bakery.example.com/home/");
    expect(result.title).toBe("Home");
    expect(result.text).toContain("Fresh bread");
    expect(result.text).toContain("Every morning.");
    expect(result.text).not.toContain("hidden");
    expect(result.links).toEqual([
      "https://bakery.example.com/about",
      "https://bakery.example.com/home/services",
      "https://other.example.org/",
    ]);
    expect(result.images).toEqual([
      { src: "https://bakery.example.com/img/loaf.jpg", alt: "A loaf" },
      { src: "https://cdn.example.org/x.png", alt: "" },
    ]);
  });

  it("follows the page's <base> address", () => {
    const html = page(`<a href="team">Team</a>`, `<base href="/site/">`);
    expect(extractPage(html, "https://a.example/x/y").links).toEqual([
      "https://a.example/site/team",
    ]);
  });
});

describe("createFetchScraper", () => {
  it("fetches a page with a plain user agent and returns what it found", async () => {
    const { fetch, calls } = fakeFetch({
      "https://bakery.example.com/": { body: page("<h1>Hello</h1>") },
    });
    const scraped = await createFetchScraper({
      resolve: publicResolver,
      fetch,
    }).scrape("https://bakery.example.com/");
    expect(scraped.status).toBe(200);
    expect(scraped.title).toBe("Home");
    expect(scraped.text).toContain("Hello");
    expect(calls[0]!.headers.get("user-agent")).toBe(SCRAPER_USER_AGENT);
    expect(SCRAPER_USER_AGENT).not.toMatch(/@|webdesigner|crm/i);
  });

  it("refuses an address that is not http or https", async () => {
    const { fetch } = fakeFetch({});
    for (const url of [
      "ftp://a.example/",
      "javascript:alert(1)",
      "not a url",
    ]) {
      await expect(
        createFetchScraper({ resolve: publicResolver, fetch }).scrape(url),
      ).rejects.toMatchObject({ kind: "invalid-url" });
    }
  });

  it("says why a page could not be read: an error status, not a web page, too large, no answer", async () => {
    const { fetch } = fakeFetch({
      "https://a.example/missing": { status: 404, body: "" },
      "https://a.example/file.pdf": { type: "application/pdf", body: "%PDF" },
      "https://a.example/big": { body: "x".repeat(2_000) },
      "https://a.example/down": new TypeError("fetch failed"),
    });
    const scraper = createFetchScraper({
      resolve: publicResolver,
      fetch,
      maxBytes: 1_000,
    });
    const kind = (url: string) =>
      scraper.scrape(url).then(
        () => "ok",
        (error: ScrapeError) => error.kind,
      );
    expect(await kind("https://a.example/missing")).toBe("http");
    expect(await kind("https://a.example/file.pdf")).toBe("not-html");
    expect(await kind("https://a.example/big")).toBe("too-large");
    expect(await kind("https://a.example/down")).toBe("network");
  });

  it("gives up on a page that takes too long", async () => {
    const slow = (async (_input: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "TimeoutError")),
        );
      })) as typeof globalThis.fetch;
    await expect(
      createFetchScraper({
        resolve: publicResolver,
        fetch: slow,
        timeoutMs: 20,
      }).scrape("https://a.example/"),
    ).rejects.toMatchObject({ kind: "timeout" });
  });
});

describe("the address guard in every request (P7.8)", () => {
  it("never asks for a page at a private address, at the start or after a redirect", async () => {
    const { fetch, calls } = fakeFetch({
      "https://a.example/": {
        status: 302,
        body: "",
        location: "http://169.254.169.254/latest/meta-data/",
      },
    });
    const scraper = createFetchScraper({ resolve: publicResolver, fetch });
    await expect(scraper.scrape("http://127.0.0.1/")).rejects.toMatchObject({
      kind: "unsafe-address",
    });
    expect(calls).toHaveLength(0);
    await expect(scraper.scrape("https://a.example/")).rejects.toMatchObject({
      kind: "unsafe-address",
      url: "http://169.254.169.254/latest/meta-data/",
    });
    expect(calls.map((c) => c.url)).toEqual(["https://a.example/"]);
  });

  it("refuses a name that resolves inside the network", async () => {
    const { fetch, calls } = fakeFetch({
      "https://a.example/": { body: page("<h1>Hi</h1>") },
    });
    const dns = fakeResolver({ "a.example": ["10.0.0.3"] });
    await expect(
      createFetchScraper({ resolve: dns.resolve, fetch }).scrape(
        "https://a.example/",
      ),
    ).rejects.toMatchObject({ kind: "unsafe-address" });
    expect(calls).toHaveLength(0);
  });

  it("follows a safe redirect itself and keeps the address it ended on", async () => {
    const { fetch, calls } = fakeFetch({
      "http://a.example/": {
        status: 301,
        body: "",
        location: "https://www.a.example/",
      },
      "https://www.a.example/": { body: page("<h1>Hi</h1>") },
    });
    const scraped = await createFetchScraper({
      resolve: publicResolver,
      fetch,
    }).scrape("http://a.example/");
    expect(scraped.url).toBe("https://www.a.example/");
    expect(calls.every((c) => c.redirect === "manual")).toBe(true);
  });

  it("tells a redirect loop apart from a network failure", async () => {
    const { fetch } = fakeFetch({
      "https://a.example/": { status: 302, body: "", location: "/" },
    });
    await expect(
      createFetchScraper({ resolve: publicResolver, fetch }).scrape(
        "https://a.example/",
      ),
    ).rejects.toMatchObject({ kind: "too-many-redirects" });
  });

  it("fails the import when robots.txt redirects to a private address, instead of reading it as the site's wish", async () => {
    const { fetch } = fakeFetch({
      "https://a.example/robots.txt": {
        status: 301,
        body: "",
        location: "http://localhost/robots.txt",
      },
    });
    await expect(
      fetchRobots("https://a.example", { resolve: publicResolver, fetch }),
    ).rejects.toMatchObject({ kind: "unsafe-address" });
  });

  it("refuses to start a crawl at a private address, and skips a page that redirects inside", async () => {
    const routes: Routes = {
      "https://a.example/": {
        body: page(`<a href="/inside">Inside</a><a href="/about">About</a>`),
      },
      "https://a.example/inside": {
        status: 302,
        body: "",
        location: "http://192.168.0.1/",
      },
      "https://a.example/about": { body: page("", "<title>About</title>") },
    };
    const { fetch, calls } = fakeFetch(routes);
    const options = {
      scraper: createFetchScraper({ resolve: publicResolver, fetch }),
      robots: (origin: string) =>
        fetchRobots(origin, { resolve: publicResolver, fetch }),
    };
    await expect(
      crawlSite("http://[::ffff:7f00:1]/", options),
    ).rejects.toMatchObject({ kind: "unsafe-address" });
    expect(calls).toHaveLength(0);

    const result = await crawlSite("https://a.example/", options);
    expect(result.pages.map((p) => p.url)).toEqual([
      "https://a.example/",
      "https://a.example/about",
    ]);
    expect(result.skipped).toContainEqual(
      expect.objectContaining({
        url: "https://a.example/inside",
        error: expect.objectContaining({ kind: "unsafe-address" }),
      }),
    );
    expect(calls.map((c) => c.url)).not.toContain("http://192.168.0.1/");
  });
});

describe("fetchRobots", () => {
  it("follows robots.txt for our user agent and for everyone", async () => {
    const { fetch } = fakeFetch({
      "https://a.example/robots.txt": {
        type: "text/plain",
        body: "User-agent: *\nDisallow: /private/\n",
      },
    });
    const robots = await fetchRobots("https://a.example", {
      resolve: publicResolver,
      fetch,
    });
    expect(robots.isAllowed("https://a.example/about")).toBe(true);
    expect(robots.isAllowed("https://a.example/private/x")).toBe(false);
  });

  it("allows everything when there is no robots.txt, and nothing when the server fails (RFC 9309)", async () => {
    const missing = await fetchRobots("https://a.example", {
      resolve: publicResolver,
      fetch: fakeFetch({}).fetch,
    });
    expect(missing.isAllowed("https://a.example/any")).toBe(true);
    const failing = await fetchRobots("https://a.example", {
      resolve: publicResolver,
      fetch: fakeFetch({
        "https://a.example/robots.txt": { status: 503, body: "" },
      }).fetch,
    });
    expect(failing.isAllowed("https://a.example/any")).toBe(false);
  });
});

describe("crawlSite", () => {
  const site: Routes = {
    "https://a.example/robots.txt": {
      type: "text/plain",
      body: "User-agent: *\nDisallow: /secret\n",
    },
    "https://a.example/": {
      body: page(
        `<a href="/about">About</a><a href="/secret">Secret</a>
         <a href="/menu.pdf">Menu</a><a href="https://b.example/">B</a>
         <a href="/about#team">Team</a><a href="/contact">Contact</a>`,
      ),
    },
    "https://a.example/about": {
      body: page(`<a href="/">Home</a>`, "<title>About</title>"),
    },
    "https://a.example/contact": { body: page("", "<title>Contact</title>") },
  };

  const options = (routes: Routes, extra = {}) => {
    const { fetch, calls } = fakeFetch(routes);
    return {
      calls,
      options: {
        scraper: createFetchScraper({ resolve: publicResolver, fetch }),
        robots: (origin: string) =>
          fetchRobots(origin, { resolve: publicResolver, fetch }),
        ...extra,
      },
    };
  };

  it("reads the pages of one site, once each, in link order, and keeps to robots.txt", async () => {
    const { options: o, calls } = options(site);
    const result = await crawlSite("https://a.example/", o);
    expect(result.pages.map((p) => p.url)).toEqual([
      "https://a.example/",
      "https://a.example/about",
      "https://a.example/contact",
    ]);
    expect(result.skipped).toContainEqual({
      url: "https://a.example/secret",
      reason: "robots",
    });
    // Another host and a file that is not a page are never asked for.
    const asked = calls.map((c) => c.url);
    expect(asked).not.toContain("https://b.example/");
    expect(asked).not.toContain("https://a.example/menu.pdf");
    expect(asked).not.toContain("https://a.example/secret");
    expect(result.stoppedBy).toBeNull();
  });

  it("stops at the page limit and at the time limit, and says so", async () => {
    const byPages = await crawlSite(
      "https://a.example/",
      options(site, { maxPages: 2 }).options,
    );
    expect(byPages.pages).toHaveLength(2);
    expect(byPages.stoppedBy).toBe("pages");

    let clock = 0;
    const byTime = await crawlSite(
      "https://a.example/",
      options(site, {
        timeBudgetMs: 1_000,
        now: () => {
          clock += 600;
          return clock;
        },
      }).options,
    );
    expect(byTime.pages.length).toBeLessThan(3);
    expect(byTime.stoppedBy).toBe("time");
  });

  it("fails with a reason when the first page cannot be read or is not allowed, and skips a later page that fails", async () => {
    await expect(
      crawlSite("https://a.example/secret", options(site).options),
    ).rejects.toMatchObject({ kind: "blocked" });
    await expect(
      crawlSite("https://nothing.example/", options(site).options),
    ).rejects.toMatchObject({ kind: "http" });

    const broken = { ...site, "https://a.example/about": new TypeError("x") };
    const result = await crawlSite(
      "https://a.example/",
      options(broken).options,
    );
    expect(result.pages.map((p) => p.url)).toEqual([
      "https://a.example/",
      "https://a.example/contact",
    ]);
    expect(result.skipped).toContainEqual(
      expect.objectContaining({
        url: "https://a.example/about",
        reason: "error",
      }),
    );
  });

  it("accepts any Scraper, such as the test mock", async () => {
    const scraper: Scraper = {
      scrape: async (url) => ({
        url,
        status: 200,
        title: "T",
        html: "",
        text: "",
        links: [],
        images: [],
      }),
    };
    const result = await crawlSite("https://c.example/", {
      scraper,
      robots: async () => ({ isAllowed: () => true }),
    });
    expect(result.pages).toHaveLength(1);
  });
});

describe("crawlSite: the site the first address lands on (P7.9)", () => {
  // The start redirects; every later page is on the origin it ended on, and
  // that origin's robots.txt applies.
  const crawl = (start: string, routes: Routes) => {
    const { fetch, calls } = fakeFetch(routes);
    const robotsAsked: string[] = [];
    const run = crawlSite(start, {
      scraper: createFetchScraper({ resolve: publicResolver, fetch }),
      robots: (origin: string) => {
        robotsAsked.push(origin);
        return fetchRobots(origin, { resolve: publicResolver, fetch });
      },
    });
    return { run, calls, robotsAsked };
  };
  const asked = (calls: { url: string }[], url: string) =>
    calls.filter((c) => c.url === url).length;

  it("reads the whole site when http:// sends to https://, and never reads the start again", async () => {
    const { run, calls, robotsAsked } = crawl("http://a.example/", {
      "http://a.example/": {
        status: 301,
        body: "",
        location: "https://a.example/",
      },
      "https://a.example/": {
        body: page(
          `<a href="/">Home</a><a href="http://a.example/">Home (old)</a>
           <a href="/about">About</a><a href="https://a.example/contact">Contact</a>`,
        ),
      },
      "https://a.example/about": {
        body: page(`<a href="/">Home</a>`, "<title>About</title>"),
      },
      "https://a.example/contact": {
        body: page("", "<title>Contact</title>"),
      },
    });
    const result = await run;
    expect(result.pages.map((p) => p.url)).toEqual([
      "https://a.example/",
      "https://a.example/about",
      "https://a.example/contact",
    ]);
    expect(result.skipped).toEqual([]);
    // The start origin's robots.txt for the first request, the final one's
    // for the rest.
    expect(robotsAsked).toEqual(["http://a.example", "https://a.example"]);
    // The home page and the start address are each asked for once.
    expect(asked(calls, "https://a.example/")).toBe(1);
    expect(asked(calls, "http://a.example/")).toBe(1);
  });

  it("reads the whole site when example.com sends to www, and keeps to the www robots.txt", async () => {
    const { run, calls } = crawl("https://a.example/", {
      // The bare name's robots.txt would keep /about out; it is not the
      // site that is read.
      "https://a.example/robots.txt": {
        type: "text/plain",
        body: "User-agent: *\nDisallow: /about\n",
      },
      "https://a.example/": {
        status: 301,
        body: "",
        location: "https://www.a.example/",
      },
      "https://www.a.example/robots.txt": {
        type: "text/plain",
        body: "User-agent: *\nDisallow: /secret\n",
      },
      "https://www.a.example/": {
        body: page(
          `<a href="/about">About</a><a href="/secret">Secret</a>
           <a href="https://a.example/contact">Contact (bare)</a>`,
        ),
      },
      "https://www.a.example/about": {
        body: page("", "<title>About</title>"),
      },
    });
    const result = await run;
    expect(result.pages.map((p) => p.url)).toEqual([
      "https://www.a.example/",
      "https://www.a.example/about",
    ]);
    expect(result.skipped).toEqual([
      { url: "https://www.a.example/secret", reason: "robots" },
    ]);
    // Still one origin: a link back to the bare name is not followed.
    expect(asked(calls, "https://a.example/contact")).toBe(0);
    expect(asked(calls, "https://www.a.example/secret")).toBe(0);
  });

  it("fails when the final origin's robots.txt does not allow the page it landed on", async () => {
    const { run } = crawl("http://a.example/", {
      "http://a.example/": {
        status: 301,
        body: "",
        location: "https://a.example/",
      },
      "https://a.example/robots.txt": {
        type: "text/plain",
        body: "User-agent: *\nDisallow: /\n",
      },
      "https://a.example/": { body: page(`<a href="/about">About</a>`) },
    });
    await expect(run).rejects.toMatchObject({
      kind: "blocked",
      url: "https://a.example/",
    });
  });

  it("crawls another site's origin only, when the first page lands there", async () => {
    const { run, calls } = crawl("https://old.example/", {
      "https://old.example/": {
        status: 302,
        body: "",
        location: "https://new.example/welcome",
      },
      "https://new.example/welcome": {
        body: page(
          `<a href="/about">About</a><a href="https://old.example/about">Old about</a>`,
        ),
      },
      "https://new.example/about": {
        body: page(`<a href="/welcome">Home</a>`, "<title>About</title>"),
      },
      "https://old.example/about": { body: page("", "<title>Old</title>") },
    });
    const result = await run;
    expect(result.pages.map((p) => p.url)).toEqual([
      "https://new.example/welcome",
      "https://new.example/about",
    ]);
    expect(asked(calls, "https://old.example/about")).toBe(0);
    expect(asked(calls, "https://new.example/welcome")).toBe(1);
  });

  it("reads a page once when a later link redirects to a page already read", async () => {
    const { run } = crawl("https://a.example/", {
      "https://a.example/": {
        body: page(`<a href="/about">About</a><a href="/old-about">Old</a>`),
      },
      "https://a.example/about": { body: page("", "<title>About</title>") },
      "https://a.example/old-about": {
        status: 301,
        body: "",
        location: "https://a.example/about",
      },
    });
    const result = await run;
    expect(result.pages.map((p) => p.url)).toEqual([
      "https://a.example/",
      "https://a.example/about",
    ]);
  });
});
