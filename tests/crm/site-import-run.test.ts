import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaStore } from "@/crm/media/import";
import {
  importSite,
  MAX_EXTRACT_BYTES,
  readSite,
  type ImportDeps,
} from "@/crm/site-import/run";
import { FAILURE, NOTES } from "@/crm/site-import/strings";
import { SiteRepositoryError } from "@/crm/sites";
import { siteExtractSchema, type SiteExtract } from "@/scrape";
import {
  DEFAULT_TEMPLATE,
  scrapedStyleTokens,
  siteSpecSchema,
  suggestScrapedStyle,
  type ScrapedStyleChoice,
  type SiteSpec,
} from "@/spec";
import type { Database } from "@/types/database.types";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import { ABOUT, CONTACT, HOME, MENU } from "../ai/scrape-helpers";
import { jpeg, png } from "../scrape/image-bytes";
import { publicResolver, routeFetch, type FakeRoute } from "../scrape/net";

// P7.10: the import's two server steps, with a fake network (fetch and
// resolver), a mocked AI and an in-memory store. Reading: who may, then the
// address, the crawl, the extraction and the text check, all before any AI
// call. Importing: who may, the request (the extract comes back from the
// browser and is checked again), the limits, the AI, the pictures, the save,
// and the usage log, in that order. Every failure is an outcome in plain
// words, never a throw. The save and storage against the real database and
// bucket are in tests/integration/site-import.test.ts.

const order: string[] = [];

const permission = vi.hoisted(() => ({ may: vi.fn() }));
vi.mock("@/crm/generation/permission", () => ({
  mayStartWriting: permission.may,
}));

const usage = vi.hoisted(() => ({ reserve: vi.fn(), finish: vi.fn() }));
vi.mock("@/crm/ai-usage-repository", async (original) => ({
  ...(await original<typeof import("@/crm/ai-usage-repository")>()),
  reserveAiCall: usage.reserve,
  finishAiCall: usage.finish,
}));

const settings = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/crm/organisation-settings-repository", () => ({
  getOrganisationSettings: settings.get,
}));

const repo = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/crm/site-repository", async (original) => ({
  ...(await original<typeof import("@/crm/site-repository")>()),
  createSite: repo.create,
}));

/** A database that fails the test if anything uses it (the repositories are mocked). */
const untouchedDb = new Proxy(
  {},
  {
    get() {
      throw new Error("The database was used");
    },
  },
) as SupabaseClient<Database>;

const ORG = "00000000-0000-4000-8000-000000000001";
const PROJECT = "00000000-0000-4000-8000-0000000000aa";
const AUTHOR = "00000000-0000-4000-8000-0000000000bb";
const SITE_ID = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";
const actor = {
  db: untouchedDb,
  organisationId: ORG,
  projectId: PROJECT,
  authorId: AUTHOR,
};

const WWW = "https://www.fennel.example";
const html = (body: string): FakeRoute => ({
  type: "text/html; charset=utf-8",
  body,
});

/** The bakery, reached from `http://fennel.example/` (it redirects to www, P7.9). */
function bakeryRoutes(): Record<string, FakeRoute> {
  return {
    "http://fennel.example/": { status: 301, location: `${WWW}/` },
    "https://fennel.example/": { status: 301, location: `${WWW}/` },
    [`${WWW}/`]: html(HOME),
    [`${WWW}/about-us`]: html(ABOUT),
    [`${WWW}/menu`]: html(MENU),
    [`${WWW}/contact`]: html(CONTACT),
    [`${WWW}/img/logo.png`]: { type: "image/png", body: png(200, 80) },
    [`${WWW}/img/loaf.jpg`]: { type: "image/jpeg", body: jpeg(1200, 800) },
    [`${WWW}/img/oven.jpg`]: { type: "image/jpeg", body: jpeg(800, 600) },
  };
}

function network(routes = bakeryRoutes()) {
  const fake = routeFetch(routes);
  const fetch: typeof globalThis.fetch = async (input, init) => {
    order.push("fetch");
    return fake.fetch(input, init);
  };
  return { fetch, resolve: publicResolver, calls: fake.calls };
}

function memoryStore() {
  const files = new Map<string, string>();
  const removed: string[] = [];
  const store: MediaStore = {
    used: async () => 0,
    put: async (path, _bytes, type) => {
      order.push("put");
      if (files.has(path)) return false;
      files.set(path, type);
      return true;
    },
    remove: async (paths) => {
      order.push("remove");
      for (const path of paths) files.delete(path);
      removed.push(...paths);
      return [...paths];
    },
    publicUrl: (path) => `http://storage.test/${path}`,
  };
  return { store, files, removed };
}

function ai(script = [loadClaudeFixture("scrape-mapping-bakery")]) {
  const claude = createMockClaude(script);
  const create = claude.messages.create.bind(claude.messages);
  claude.messages.create = async (params) => {
    order.push("ai");
    return create(params);
  };
  return claude;
}

function deps(over: Partial<ImportDeps> = {}): ImportDeps {
  return {
    actor,
    personDb: untouchedDb,
    ai: { client: ai() },
    apiUrl: "http://storage.test",
    network: network(),
    store: memoryStore().store,
    clock: () => 0,
    now: new Date("2026-12-03T10:00:00.000Z"),
    retryDelayMs: 0,
    sleep: async () => undefined,
    ...over,
  };
}

/** What the read step gives for the bakery. */
async function readBakery(): Promise<{ address: string; site: SiteExtract }> {
  const out = await readSite(deps(), { address: "http://fennel.example/" });
  if (!out.ok) throw new Error(`read failed: ${out.failure.code}`);
  order.length = 0;
  return { address: out.address, site: out.site };
}

function choiceFor(site: SiteExtract): ScrapedStyleChoice {
  return {
    ...suggestScrapedStyle(site, DEFAULT_TEMPLATE).choice,
    brandColor: "#1d4ed8",
  };
}

beforeEach(() => {
  order.length = 0;
  permission.may.mockImplementation(async () => {
    order.push("permission");
    return true;
  });
  usage.reserve.mockImplementation(async () => {
    order.push("reserve");
    return { ok: true, id: "usage_1" };
  });
  usage.finish.mockImplementation(async () => {
    order.push("finish");
  });
  settings.get.mockImplementation(async () => ({
    limits: {
      aiRequestsPerDay: 100,
      aiTokensPerMonth: 500_000,
      aiSiteRequestsPerHour: 10,
      maxUploadMb: 50,
    },
  }));
  repo.create.mockImplementation(async (_db, input: { spec: SiteSpec }) => {
    order.push("save");
    const spec = siteSpecSchema.parse({
      ...input.spec,
      meta: { ...input.spec.meta, id: SITE_ID, version: 1 },
    });
    return {
      id: SITE_ID,
      organisationId: ORG,
      projectId: PROJECT,
      createdAt: "2026-12-03T10:00:00.000Z",
      current: { version: 1, spec },
    };
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

const failure = (code: keyof typeof FAILURE) => ({
  ok: false,
  failure: { code, ...FAILURE[code] },
});

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

describe("readSite: who may, before any request", () => {
  it("refuses a request that is not an address", async () => {
    for (const input of [
      null,
      "fennel.example",
      {},
      { address: 5 },
      { address: "fennel.example", extra: true },
      { address: `https://fennel.example/${"a".repeat(2100)}` },
    ]) {
      const net = network();
      const out = await readSite(deps({ network: net }), input);
      expect(out).toEqual(failure("invalid_request"));
      expect(net.calls).toHaveLength(0);
    }
    expect(permission.may).not.toHaveBeenCalled();
  });

  it("refuses anyone who is not signed in, without reading anything", async () => {
    const net = network();
    const out = await readSite(deps({ actor: null, network: net }), {
      address: "fennel.example",
    });
    expect(out).toEqual(failure("not_signed_in"));
    expect(net.calls).toHaveLength(0);
    expect(permission.may).not.toHaveBeenCalled();
  });

  it("refuses a person who may not start writing on their project (a client, a team member not on it)", async () => {
    permission.may.mockImplementation(async () => false);
    const net = network();
    const out = await readSite(deps({ network: net }), {
      address: "fennel.example",
    });
    expect(out).toEqual(failure("not_allowed"));
    expect(net.calls).toHaveLength(0);
    const [, asked] = permission.may.mock.calls[0] as unknown as [
      unknown,
      unknown,
    ];
    expect(asked).toEqual({
      organisationId: ORG,
      projectId: PROJECT,
      userId: AUTHOR,
    });
  });

  it("says the AI is not set up before reading a site it could not write", async () => {
    const net = network();
    const out = await readSite(deps({ ai: null, network: net }), {
      address: "fennel.example",
    });
    expect(out).toEqual(failure("ai_not_set_up"));
    expect(net.calls).toHaveLength(0);
  });
});

describe("readSite: the site", () => {
  it("reads the site the address lands on and gives the extract, the address as asked, and no AI call", async () => {
    const claude = ai([]);
    const out = await readSite(deps({ ai: { client: claude } }), {
      address: "  http://Fennel.example/  ",
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    // Tidied, but the address asked for (P7.7), not where it redirected.
    expect(out.address).toBe("http://fennel.example/");
    expect(out.site.pages.map((p) => p.url)).toEqual([
      `${WWW}/`,
      `${WWW}/about-us`,
      `${WWW}/menu`,
      `${WWW}/contact`,
    ]);
    expect(out.notes).toEqual([]);
    // What goes to the browser comes back through this schema.
    expect(siteExtractSchema.parse(out.site)).toEqual(out.site);
    expect(claude.calls).toHaveLength(0);
    expect(order[0]).toBe("permission");
  });

  it("refuses a private address before any request", async () => {
    const net = network();
    const out = await readSite(deps({ network: net }), {
      address: "http://127.0.0.1/",
    });
    expect(out).toEqual(failure("unsafe_address"));
    expect(net.calls).toHaveLength(0);
  });

  it("refuses something that is not a web address", async () => {
    const out = await readSite(deps(), { address: "ftp://fennel.example/" });
    expect(out).toEqual(failure("invalid_url"));
  });

  it("stops at a robots.txt that keeps importers out", async () => {
    const routes = bakeryRoutes();
    routes[`${WWW}/robots.txt`] = {
      type: "text/plain",
      body: "User-agent: *\nDisallow: /",
    };
    const out = await readSite(deps({ network: network(routes) }), {
      address: "fennel.example",
    });
    expect(out).toEqual(failure("blocked"));
  });

  it("says when the site cannot be reached", async () => {
    const routes = bakeryRoutes();
    routes["https://fennel.example/"] = { status: 503 };
    const out = await readSite(deps({ network: network(routes) }), {
      address: "https://fennel.example/",
    });
    expect(out).toEqual(failure("server_error"));
  });

  it("stops a site whose text is written by JavaScript, before any AI call", async () => {
    const claude = ai([]);
    const shell = `<html><head><title>App</title><script src="/app.js"></script></head><body><div id="root"></div></body></html>`;
    const out = await readSite(
      deps({
        ai: { client: claude },
        network: network({ "https://app.example/": html(shell) }),
      }),
      { address: "https://app.example/" },
    );
    expect(out).toEqual(failure("needs_javascript"));
    expect(claude.calls).toHaveLength(0);
  });

  it("lists the pages it could not read beside the result", async () => {
    const routes = bakeryRoutes();
    delete routes[`${WWW}/menu`];
    const out = await readSite(deps({ network: network(routes) }), {
      address: "fennel.example",
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.notes).toEqual([NOTES.failed(1, "/menu")]);
  });

  it("keeps what goes to the browser under the size a request may carry, dropping later pages first", async () => {
    // Many ordinary paragraphs (clipping cuts one long one, not many).
    const long = Array.from(
      { length: 300 },
      () => `<p>${"Bread and more bread. ".repeat(23)}</p>`,
    ).join("");
    const page = (title: string) =>
      `<html lang="en"><head><title>${title}</title></head><body><main><h1>${title}</h1>${long}</main></body></html>`;
    const routes: Record<string, FakeRoute> = {
      "https://big.example/": html(
        `<html lang="en"><head><title>Home</title></head><body><nav><a href="/a">A</a> <a href="/b">B</a> <a href="/c">C</a> <a href="/d">D</a> <a href="/e">E</a></nav><main><h1>Home</h1><p>Welcome to the big bakery.</p></main></body></html>`,
      ),
    };
    for (const p of ["a", "b", "c", "d", "e"]) {
      routes[`https://big.example/${p}`] = html(page(p));
    }
    const out = await readSite(deps({ network: network(routes) }), {
      address: "https://big.example/",
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(siteExtractSchema.safeParse(out.site).success).toBe(true);
    const bytes = new TextEncoder().encode(JSON.stringify(out.site)).length;
    expect(bytes).toBeLessThanOrEqual(MAX_EXTRACT_BYTES);
    expect(out.site.pages[0]!.url).toBe("https://big.example/");
    const dropped = 6 - out.site.pages.length;
    expect(dropped).toBeGreaterThan(0);
    expect(out.notes).toContain(NOTES.tooLong(dropped));
  });
});

// ---------------------------------------------------------------------------
// Importing
// ---------------------------------------------------------------------------

describe("importSite: who may and what is asked, before any limit or AI call", () => {
  it("refuses a request whose extract is not one the reader makes", async () => {
    const { address, site } = await readBakery();
    const claude = ai([]);
    const bad: unknown[] = [
      { address, site, style: choiceFor(site), extra: 1 },
      { address, site: { ...site, pages: [] }, style: choiceFor(site) },
      {
        address,
        site: { ...site, logo: { src: "file:///etc/passwd", alt: "" } },
        style: choiceFor(site),
      },
      { address, site, style: { ...choiceFor(site), headingFont: "Comic" } },
      { address, site },
    ];
    for (const input of bad) {
      const out = await importSite(deps({ ai: { client: claude } }), input);
      expect(out).toEqual(failure("invalid_request"));
    }
    expect(claude.calls).toHaveLength(0);
    expect(usage.reserve).not.toHaveBeenCalled();
  });

  it("refuses anyone not signed in, anyone who may not write, and an organisation with no AI", async () => {
    const { address, site } = await readBakery();
    const input = { address, site, style: choiceFor(site) };
    expect(await importSite(deps({ actor: null }), input)).toEqual(
      failure("not_signed_in"),
    );
    expect(await importSite(deps({ personDb: null }), input)).toEqual(
      failure("not_signed_in"),
    );
    expect(await importSite(deps({ ai: null }), input)).toEqual(
      failure("ai_not_set_up"),
    );
    permission.may.mockImplementation(async () => false);
    expect(await importSite(deps(), input)).toEqual(failure("not_allowed"));
    expect(usage.reserve).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("refuses a private address sent with the extract", async () => {
    const { site } = await readBakery();
    const out = await importSite(deps(), {
      address: "http://10.0.0.1/",
      site,
      style: choiceFor(site),
    });
    expect(out).toEqual(failure("unsafe_address"));
    expect(usage.reserve).not.toHaveBeenCalled();
  });

  it("stops at a reached limit with nothing called, stored or saved", async () => {
    const { address, site } = await readBakery();
    for (const [reason, code] of [
      ["month", "limit_month"],
      ["day", "limit_day"],
      ["busy", "busy"],
    ] as const) {
      usage.reserve.mockImplementationOnce(async () => ({
        ok: false,
        reason,
      }));
      const claude = ai([]);
      const media = memoryStore();
      const out = await importSite(
        deps({ ai: { client: claude }, store: media.store }),
        { address, site, style: choiceFor(site) },
      );
      expect(out).toEqual(failure(code));
      expect(claude.calls).toHaveLength(0);
      expect(media.files.size).toBe(0);
    }
    expect(repo.create).not.toHaveBeenCalled();
    expect(usage.finish).not.toHaveBeenCalled();
  });
});

describe("importSite: the site", () => {
  it("writes, stores the pictures, saves version 1 and logs the usage, in that order", async () => {
    const { address, site } = await readBakery();
    const style = choiceFor(site);
    const claude = ai();
    const media = memoryStore();
    const out = await importSite(
      deps({ ai: { client: claude }, store: media.store }),
      { address, site, style },
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.siteId).toBe(SITE_ID);
    expect(out.version).toBe(1);
    expect(order).toEqual([
      "permission",
      "reserve",
      "ai",
      // The logo, the hero's and the about's picture.
      "fetch",
      "put",
      "fetch",
      "put",
      "fetch",
      "put",
      "save",
      "finish",
    ]);

    const [, saved] = repo.create.mock.calls[0] as [
      unknown,
      {
        organisationId: string;
        projectId: string;
        authorId: string;
        spec: SiteSpec;
        changeSummary: string;
      },
    ];
    expect(saved.organisationId).toBe(ORG);
    expect(saved.projectId).toBe(PROJECT);
    expect(saved.authorId).toBe(AUTHOR);
    expect(saved.changeSummary).toBe("Imported from fennel.example");
    const spec = siteSpecSchema.parse(saved.spec);
    expect(spec.source).toEqual({
      origin: "url",
      sourceUrl: "http://fennel.example/",
    });
    expect(spec.design.tokens).toEqual(
      scrapedStyleTokens(style, DEFAULT_TEMPLATE).tokens,
    );
    expect(spec.redirects).toEqual([
      { from: "/about-us", to: "/about" },
      { from: "/menu", to: "/services" },
    ]);
    expect(spec.mediaLibrary).toHaveLength(3);
    expect(spec.meta.logo).toBeDefined();
    expect(media.files.size).toBe(3);

    const [, finished] = usage.finish.mock.calls[0] as [
      unknown,
      { id: string; siteId: string; usage: { calls: number } },
    ];
    expect(finished.id).toBe("usage_1");
    expect(finished.siteId).toBe(SITE_ID);
    expect(finished.usage.calls).toBe(1);
    expect(out.usage).toEqual(finished.usage);
    const [, reserved] = usage.reserve.mock.calls[0] as [
      unknown,
      { kind: string; projectId: string; siteId?: string },
    ];
    expect(reserved).toMatchObject({ kind: "create", projectId: PROJECT });
    expect(reserved.siteId).toBeUndefined();
  });

  it("names the pictures that could not be imported beside the result", async () => {
    const routes = bakeryRoutes();
    delete routes[`${WWW}/img/oven.jpg`];
    const { address, site } = await readBakery();
    const out = await importSite(deps({ network: network(routes) }), {
      address,
      site,
      style: choiceFor(site),
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.notes).toContain(NOTES.picturesSkipped(1));
  });

  it("reports an AI failure with nothing stored or saved, and logs the tokens it used", async () => {
    const { address, site } = await readBakery();
    const invalid = loadClaudeFixture("scrape-mapping-bakery-invalid");
    const claude = ai([invalid, invalid, invalid]);
    const media = memoryStore();
    const out = await importSite(
      deps({ ai: { client: claude }, store: media.store }),
      { address, site, style: choiceFor(site) },
    );
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.failure).toEqual({ code: "ai_failed", ...FAILURE.ai_failed });
    expect(media.files.size).toBe(0);
    expect(repo.create).not.toHaveBeenCalled();
    const [, finished] = usage.finish.mock.calls[0] as [
      unknown,
      { usage: { calls: number }; siteId?: string },
    ];
    expect(finished.usage.calls).toBe(3);
    expect(finished.siteId).toBeUndefined();
    expect(out.usage?.calls).toBe(3);
  });

  it("stops the AI at the import's deadline, so the function ends in time", async () => {
    const { address, site } = await readBakery();
    const claude = ai([]);
    let calls = 0;
    // The import starts at 0; every later reading is past every deadline.
    const clock = () => (calls++ === 0 ? 0 : 1e12);
    const out = await importSite(deps({ ai: { client: claude }, clock }), {
      address,
      site,
      style: choiceFor(site),
    });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.failure.code).toBe("ai_failed");
    expect(claude.calls).toHaveLength(0);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("removes the stored pictures when the save fails, and says nothing was saved", async () => {
    repo.create.mockImplementationOnce(async () => {
      order.push("save");
      throw new SiteRepositoryError("query_failed", "down");
    });
    const { address, site } = await readBakery();
    const media = memoryStore();
    const out = await importSite(deps({ store: media.store }), {
      address,
      site,
      style: choiceFor(site),
    });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.failure).toEqual({
      code: "save_failed",
      ...FAILURE.save_failed,
    });
    expect(media.removed).toHaveLength(3);
    expect(media.files.size).toBe(0);
    expect(order.slice(-3)).toEqual(["save", "remove", "finish"]);
    // The tokens were spent: they are logged and reported.
    expect(out.usage?.calls).toBe(1);
  });

  it("saves the site without pictures when storage fails, and says so", async () => {
    const { address, site } = await readBakery();
    const store: MediaStore = {
      used: async () => {
        throw new Error("storage down");
      },
      put: async () => false,
      remove: async () => [],
      publicUrl: (p) => p,
    };
    const out = await importSite(deps({ store }), {
      address,
      site,
      style: choiceFor(site),
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.notes).toContain(NOTES.picturesSkipped(3));
    expect(usage.finish).toHaveBeenCalledTimes(1);
  });

  it("never throws: settings that cannot be read are an outcome, with nothing reserved", async () => {
    settings.get.mockImplementationOnce(async () => {
      throw new Error("database down");
    });
    const { address, site } = await readBakery();
    const out = await importSite(deps(), {
      address,
      site,
      style: choiceFor(site),
    });
    expect(out).toEqual(failure("unknown"));
    expect(usage.reserve).not.toHaveBeenCalled();
    expect(usage.finish).not.toHaveBeenCalled();
  });

  it("does not log a failed log as a failed import", async () => {
    usage.finish.mockImplementationOnce(async () => {
      throw new Error("log down");
    });
    const { address, site } = await readBakery();
    const out = await importSite(deps(), {
      address,
      site,
      style: choiceFor(site),
    });
    expect(out.ok).toBe(true);
  });
});

describe("importSite: how long the AI gets", () => {
  /** The import starts at 0; every later look at the clock is `later`. */
  async function importAt(later: number, local: boolean) {
    const { address, site } = await readBakery();
    let looked = 0;
    return importSite(
      deps({
        ai: { client: Object.assign(ai(), local ? { local } : {}) },
        clock: () => (looked++ === 0 ? 0 : later),
      }),
      { address, site, style: choiceFor(site) },
    );
  }

  it("a service on this machine may still be writing after five minutes", async () => {
    expect((await importAt(300_000, true)).ok).toBe(true);
  });

  it("a hosted service may not", async () => {
    expect(await importAt(200_000, false)).toEqual(failure("ai_failed"));
  });

  it("a service on this machine is stopped at ten minutes", async () => {
    expect(await importAt(600_000, true)).toEqual(failure("ai_failed"));
  });
});
