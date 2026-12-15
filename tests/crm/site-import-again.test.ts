import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mapScrapedSite } from "@/ai";
import {
  blogAddresses,
  importSiteAgain,
  mergeRedirects,
  readSiteAgain,
} from "@/crm/site-import/again";
import type { ImportDeps } from "@/crm/site-import/run";
import { FAILURE, NOTES, SUMMARY } from "@/crm/site-import/strings";
import { notKeptWarning } from "@/crm/generation/strings";
import { SiteRepositoryError } from "@/crm/sites";
import type { SiteExtract } from "@/scrape";
import { DEFAULT_TEMPLATE, siteSpecSchema, type SiteSpec } from "@/spec";
import type { Database } from "@/types/database.types";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import {
  ABOUT,
  CONTACT,
  DIRECTORY_PAGES,
  HOME,
  MENU,
} from "../ai/scrape-helpers";
import { publicResolver, routeFetch, type FakeRoute } from "../scrape/net";

// P7.11: "Import Again" on a site made from a URL. Two server steps, as the
// first import: read the stored address again (no AI, nothing stored), then
// write the text again and save the next version on the site's base version,
// keeping the team's work (`carryOverTeamWork`, P4.12): the stored tokens,
// template, source, media library, pictures and hidden sections, and the
// stored redirects (new ones are added only for old addresses not yet
// redirected). Fake network, mocked AI, mocked repositories; the database is
// in tests/integration/site-import-again.test.ts.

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

const repo = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn() }));
vi.mock("@/crm/site-repository", async (original) => ({
  ...(await original<typeof import("@/crm/site-repository")>()),
  getSite: repo.get,
  saveSite: repo.save,
}));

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
const SITE_PROJECT = "00000000-0000-4000-8000-0000000000cc";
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

function bakeryRoutes(): Record<string, FakeRoute> {
  return {
    "http://fennel.example/": { status: 301, location: `${WWW}/` },
    "https://fennel.example/": { status: 301, location: `${WWW}/` },
    [`${WWW}/`]: html(HOME),
    [`${WWW}/about-us`]: html(ABOUT),
    [`${WWW}/menu`]: html(MENU),
    [`${WWW}/contact`]: html(CONTACT),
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
    clock: () => 0,
    now: new Date("2026-12-04T10:00:00.000Z"),
    retryDelayMs: 0,
    sleep: async () => undefined,
    ...over,
  };
}

let stored: SiteSpec;
let extract: SiteExtract;

/** The bakery as the first import saved it, then worked on by the team. */
async function teamWorkedSite(): Promise<SiteSpec> {
  const read = await readSiteAgainOf(firstImport);
  extract = read;
  const mapped = await mapScrapedSite({
    client: createMockClaude([loadClaudeFixture("scrape-mapping-bakery")]),
    site: read,
    template: DEFAULT_TEMPLATE,
    sourceUrl: "http://fennel.example/",
    siteId: SITE_ID,
    updatedBy: AUTHOR,
    now: new Date("2026-12-03T10:00:00.000Z"),
  });
  const spec = mapped.spec;
  const home = spec.pages[0]!;
  const hero = home.sections.find((s) => s.type === "hero")!;
  return siteSpecSchema.parse({
    ...spec,
    meta: { ...spec.meta, id: SITE_ID, version: 3 },
    design: {
      ...spec.design,
      tokens: {
        ...spec.design.tokens,
        colors: { ...spec.design.tokens.colors, primary: "#7c2d12" },
      },
    },
    mediaLibrary: [
      {
        id: "med_team_loaf",
        kind: "image",
        url: "https://storage.test/team/loaf.jpg",
        alt: "A loaf on the counter",
        width: 1200,
        height: 800,
      },
    ],
    pages: spec.pages.map((page) =>
      page.id !== home.id
        ? page
        : {
            ...page,
            sections: page.sections.map((s) =>
              s.id === hero.id ? { ...s, media: ["med_team_loaf"] } : s,
            ),
          },
    ),
    redirects: [
      ...spec.redirects.map((r) =>
        r.from === "/about-us" ? { ...r, to: "/team-choice" } : r,
      ),
    ],
  });
}

const firstImport = "http://fennel.example/";
async function readSiteAgainOf(address: string): Promise<SiteExtract> {
  const { readSite } = await import("@/crm/site-import/run");
  const out = await readSite(deps(), { address });
  if (!out.ok) throw new Error(`read failed: ${out.failure.code}`);
  return out.site;
}

function storedSite(spec: SiteSpec, version = 3) {
  return {
    id: SITE_ID,
    organisationId: ORG,
    projectId: SITE_PROJECT,
    createdAt: "2026-12-03T10:00:00.000Z",
    current: {
      version,
      spec,
      authorId: AUTHOR,
      createdAt: "2026-12-03T10:00:00.000Z",
      changeSummary: null,
    },
  };
}

beforeEach(async () => {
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
  stored = await teamWorkedSite();
  order.length = 0;
  permission.may.mockClear();
  repo.get.mockImplementation(async () => {
    order.push("get");
    return storedSite(stored);
  });
  repo.save.mockImplementation(
    async (_db, input: { spec: SiteSpec; baseVersion: number }) => {
      order.push("save");
      return {
        version: input.baseVersion + 1,
        spec: input.spec,
        authorId: AUTHOR,
        createdAt: "2026-12-04T10:00:00.000Z",
        changeSummary: null,
      };
    },
  );
});

afterEach(() => {
  vi.clearAllMocks();
});

const failure = (code: keyof typeof FAILURE) => ({
  ok: false,
  failure: { code, ...FAILURE[code] },
});

const again = (over: Record<string, unknown> = {}) => ({
  siteId: SITE_ID,
  baseVersion: 3,
  site: extract,
  ...over,
});

// ---------------------------------------------------------------------------
// Reading again
// ---------------------------------------------------------------------------

describe("readSiteAgain", () => {
  it("reads the stored address of the site, with no AI call, and asks who may for the site's own project", async () => {
    const claude = ai([]);
    const out = await readSiteAgain(deps({ ai: { client: claude } }), {
      siteId: SITE_ID,
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.address).toBe("http://fennel.example/");
    expect(out.site.pages.map((p) => p.url)).toEqual([
      `${WWW}/`,
      `${WWW}/about-us`,
      `${WWW}/menu`,
      `${WWW}/contact`,
    ]);
    expect(claude.calls).toHaveLength(0);
    expect(order.slice(0, 2)).toEqual(["get", "permission"]);
    const [, asked] = permission.may.mock.calls[0] as unknown as [
      unknown,
      unknown,
    ];
    expect(asked).toEqual({
      organisationId: ORG,
      projectId: SITE_PROJECT,
      siteId: SITE_ID,
      userId: AUTHOR,
    });
  });

  it("refuses a request without a site id, and anyone not signed in, before any request", async () => {
    for (const input of [null, {}, { siteId: 5 }, { siteId: SITE_ID, x: 1 }]) {
      const net = network();
      expect(await readSiteAgain(deps({ network: net }), input)).toEqual(
        failure("invalid_request"),
      );
      expect(net.calls).toHaveLength(0);
    }
    const net = network();
    expect(
      await readSiteAgain(deps({ actor: null, network: net }), {
        siteId: SITE_ID,
      }),
    ).toEqual(failure("not_signed_in"));
    expect(net.calls).toHaveLength(0);
    expect(repo.get).not.toHaveBeenCalled();
  });

  it("refuses a person who may not write the site (a client), without reading it", async () => {
    permission.may.mockImplementation(async () => false);
    const net = network();
    const out = await readSiteAgain(deps({ network: net }), {
      siteId: SITE_ID,
    });
    expect(out).toEqual(failure("not_allowed"));
    expect(net.calls).toHaveLength(0);
  });

  it("says a site that is not there (or in another organisation) was not found", async () => {
    repo.get.mockImplementation(async () => {
      throw new SiteRepositoryError("not_found", "no site");
    });
    expect(await readSiteAgain(deps(), { siteId: SITE_ID })).toEqual(
      failure("site_not_found"),
    );
  });

  it("says a questionnaire site has no address to import from", async () => {
    repo.get.mockImplementation(async () =>
      storedSite({
        ...stored,
        source: { origin: "questionnaire", questionnaireAnswers: {} },
      } as unknown as SiteSpec),
    );
    const net = network();
    expect(
      await readSiteAgain(deps({ network: net }), { siteId: SITE_ID }),
    ).toEqual(failure("not_url_site"));
    expect(net.calls).toHaveLength(0);
  });

  it("says the AI is not set up before reading", async () => {
    const net = network();
    expect(
      await readSiteAgain(deps({ ai: null, network: net }), {
        siteId: SITE_ID,
      }),
    ).toEqual(failure("ai_not_set_up"));
    expect(net.calls).toHaveLength(0);
  });

  it("gives the same failures and notes as the first import", async () => {
    const routes = bakeryRoutes();
    routes[`${WWW}/robots.txt`] = {
      type: "text/plain",
      body: "User-agent: *\nDisallow: /",
    };
    expect(
      await readSiteAgain(deps({ network: network(routes) }), {
        siteId: SITE_ID,
      }),
    ).toEqual(failure("blocked"));

    const some = bakeryRoutes();
    delete some[`${WWW}/menu`];
    const out = await readSiteAgain(deps({ network: network(some) }), {
      siteId: SITE_ID,
    });
    expect(out.ok && out.notes).toEqual([NOTES.failed(1, "/menu")]);
  });

  it("refuses a stored address that is private now, before any request", async () => {
    repo.get.mockImplementation(async () =>
      storedSite({
        ...stored,
        source: { ...stored.source, sourceUrl: "http://127.0.0.1/" },
      } as SiteSpec),
    );
    const net = network();
    expect(
      await readSiteAgain(deps({ network: net }), { siteId: SITE_ID }),
    ).toEqual(failure("unsafe_address"));
    expect(net.calls).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Importing again
// ---------------------------------------------------------------------------

describe("importSiteAgain: what is kept and what is replaced", () => {
  it("saves the next version on the base version, with the new text and the team's work kept", async () => {
    const out = await importSiteAgain(deps(), again());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.version).toBe(4);
    expect(order).toEqual([
      "get",
      "permission",
      "reserve",
      "ai",
      "save",
      "finish",
    ]);
    const [, saved] = repo.save.mock.calls[0] as unknown as [
      unknown,
      {
        siteId: string;
        baseVersion: number;
        spec: SiteSpec;
        changeSummary: string;
        organisationId: string;
      },
    ];
    expect(saved.siteId).toBe(SITE_ID);
    expect(saved.organisationId).toBe(ORG);
    expect(saved.baseVersion).toBe(3);
    expect(saved.changeSummary).toBe(SUMMARY.importedAgain("fennel.example"));
    const spec = siteSpecSchema.parse(saved.spec);

    // Kept: the design tokens and template the team set, the source, the media library.
    expect(spec.design).toEqual(stored.design);
    expect(spec.source).toEqual(stored.source);
    expect(spec.mediaLibrary).toEqual(stored.mediaLibrary);
    // Kept: the picture the team put on the hero.
    const hero = spec.pages[0]!.sections.find((s) => s.type === "hero")!;
    expect(hero.media).toEqual(["med_team_loaf"]);
    // Kept: the team's redirect wins over the one read again.
    expect(spec.redirects.find((r) => r.from === "/about-us")?.to).toBe(
      "/team-choice",
    );
    // Replaced: the pages and navigation come from the new mapping.
    expect(spec.pages.map((p) => p.slug)).toEqual(
      stored.pages.map((p) => p.slug),
    );
  });

  it("adds a redirect read again for an old address the stored site does not redirect yet", async () => {
    stored = siteSpecSchema.parse({
      ...stored,
      redirects: stored.redirects.filter((r) => r.from !== "/menu"),
    });
    const out = await importSiteAgain(deps(), again());
    expect(out.ok).toBe(true);
    const [, saved] = repo.save.mock.calls[0] as unknown as [
      unknown,
      { spec: SiteSpec },
    ];
    expect(saved.spec.redirects.map((r) => r.from).sort()).toEqual(
      ["/about-us", "/menu"].sort(),
    );
    expect(saved.spec.redirects.find((r) => r.from === "/about-us")?.to).toBe(
      "/team-choice",
    );
  });

  it("copies no pictures again and says so", async () => {
    const out = await importSiteAgain(deps(), again());
    expect(out.ok && out.notes).toContain(NOTES.picturesKept);
    expect(order).not.toContain("fetch");
  });

  it("logs the usage as a whole-site rewrite (kind all) of this site, so the site's hourly limit counts it", async () => {
    await importSiteAgain(deps(), again());
    const [, reserved] = usage.reserve.mock.calls[0] as unknown as [
      unknown,
      { kind: string; siteId: string; projectId: string },
    ];
    expect(reserved).toMatchObject({
      kind: "all",
      siteId: SITE_ID,
      projectId: SITE_PROJECT,
    });
    const [, finished] = usage.finish.mock.calls[0] as unknown as [
      unknown,
      { usage: { calls: number } },
    ];
    expect(finished.usage.calls).toBe(1);
  });
});

describe("importSiteAgain: failures", () => {
  it("refuses a request that does not check, before anything", async () => {
    for (const input of [
      null,
      again({ baseVersion: 0 }),
      again({ siteId: "x" }),
      again({ site: { pages: [] } }),
      again({ style: {} }),
    ]) {
      expect(await importSiteAgain(deps(), input)).toEqual(
        failure("invalid_request"),
      );
    }
    expect(repo.get).not.toHaveBeenCalled();
  });

  it("refuses a client, with no limit reserved and no AI call", async () => {
    permission.may.mockImplementation(async () => false);
    expect(await importSiteAgain(deps(), again())).toEqual(
      failure("not_allowed"),
    );
    expect(usage.reserve).not.toHaveBeenCalled();
    expect(order).not.toContain("ai");
  });

  it("is a conflict before the AI call when the site has a newer version", async () => {
    repo.get.mockImplementation(async () => storedSite(stored, 4));
    expect(await importSiteAgain(deps(), again())).toEqual(failure("conflict"));
    expect(usage.reserve).not.toHaveBeenCalled();
    expect(order).not.toContain("ai");
  });

  it("is a conflict, with the tokens logged, when someone saves while the AI writes", async () => {
    repo.save.mockImplementation(async () => {
      throw new SiteRepositoryError("conflict", "newer", {
        baseVersion: 3,
        currentVersion: 4,
      });
    });
    const out = await importSiteAgain(deps(), again());
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.failure.code).toBe("conflict");
    expect(out.usage?.calls).toBe(1);
    expect(order.at(-1)).toBe("finish");
  });

  it("stops at the site's hourly limit with nothing written", async () => {
    usage.reserve.mockImplementation(async () => ({
      ok: false,
      reason: "site_hour",
    }));
    expect(await importSiteAgain(deps(), again())).toEqual(
      failure("limit_site"),
    );
    expect(order).not.toContain("ai");
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("says the AI could not write it, saves nothing and logs the tokens", async () => {
    const invalid = loadClaudeFixture("scrape-mapping-bakery-invalid");
    const claude = ai([invalid, invalid, invalid]);
    const out = await importSiteAgain(
      deps({ ai: { client: claude } }),
      again(),
    );
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.failure.code).toBe("ai_failed");
    expect(repo.save).not.toHaveBeenCalled();
    expect(usage.finish).toHaveBeenCalled();
  });

  it("says a questionnaire site has no address to import from", async () => {
    repo.get.mockImplementation(async () =>
      storedSite({
        ...stored,
        source: { origin: "questionnaire", questionnaireAnswers: {} },
      } as unknown as SiteSpec),
    );
    expect(await importSiteAgain(deps(), again())).toEqual(
      failure("not_url_site"),
    );
  });

  it("refuses without the AI and when not signed in", async () => {
    expect(await importSiteAgain(deps({ ai: null }), again())).toEqual(
      failure("ai_not_set_up"),
    );
    expect(await importSiteAgain(deps({ actor: null }), again())).toEqual(
      failure("not_signed_in"),
    );
  });
});

// ---------------------------------------------------------------------------
// P8.7b: Import Again with pages of their own
// ---------------------------------------------------------------------------

const NORTHSIDE = "https://northside.example";

function directoryRoutes(): Record<string, FakeRoute> {
  return Object.fromEntries(
    Object.entries(DIRECTORY_PAGES).map(([path, body]) => [
      `${NORTHSIDE}${path}`,
      html(body),
    ]),
  );
}

/** The directory, read and mapped as a first import would save it (version 3). */
async function directoryStored(): Promise<{
  spec: SiteSpec;
  site: SiteExtract;
}> {
  const { readSite } = await import("@/crm/site-import/run");
  const read = await readSite(deps({ network: network(directoryRoutes()) }), {
    address: `${NORTHSIDE}/`,
  });
  if (!read.ok) throw new Error(`read failed: ${read.failure.code}`);
  const mapped = await mapScrapedSite({
    client: createMockClaude([loadClaudeFixture("scrape-mapping-directory")]),
    site: read.site,
    template: DEFAULT_TEMPLATE,
    sourceUrl: `${NORTHSIDE}/`,
    siteId: SITE_ID,
    updatedBy: AUTHOR,
    now: new Date("2026-12-03T10:00:00.000Z"),
  });
  return {
    spec: siteSpecSchema.parse({
      ...mapped.spec,
      meta: { ...mapped.spec.meta, id: SITE_ID, version: 3 },
    }),
    site: read.site,
  };
}

/** The directory's recorded answer, with a page's key renamed (its address changed). */
function directoryAnswer(rename: Record<string, string> = {}) {
  const fixture = structuredClone(
    loadClaudeFixture("scrape-mapping-directory"),
  );
  const input = fixture.response.toolUses![0]!.input as {
    pages: Record<string, unknown>;
  };
  for (const [from, to] of Object.entries(rename)) {
    input.pages[to] = input.pages[from];
    delete input.pages[from];
  }
  return fixture;
}

async function importDirectoryAgain(
  spec: SiteSpec,
  site: SiteExtract,
  answer = directoryAnswer(),
) {
  stored = spec;
  const out = await importSiteAgain(
    deps({
      network: network(directoryRoutes()),
      ai: { client: ai([answer]) },
    }),
    again({ site }),
  );
  if (!out.ok) throw new Error(`import failed: ${out.failure.code}`);
  const [, saved] = repo.save.mock.calls[0] as unknown as [
    unknown,
    { spec: SiteSpec },
  ];
  return { out, spec: siteSpecSchema.parse(saved.spec) };
}

const BLOG_LIST = {
  id: "sec_team_blog",
  type: "blogPost",
  variant: "default",
  content: {},
  media: [],
  visible: true,
};

const post = (slug: string, category?: string) => ({
  id: `post_${slug.replace(/-/g, "_")}`,
  slug,
  title: slug,
  date: "2026-11-01",
  author: "Northside",
  tags: [],
  excerpt: "",
  body: "Text.",
  status: "published",
  ...(category ? { category } : {}),
});

describe("Import Again with pages of their own (P8.7b)", () => {
  it("keeps every page, its ids, and the team's work on a page of its own", async () => {
    const first = await directoryStored();
    const worked = structuredClone(first.spec);
    const plumbers = worked.pages.find((p) => p.id === "page_plumbers")!;
    plumbers.sections.find((s) => s.id === "sec_plumbers_custom")!.visible =
      false;
    const pricing = plumbers.sections.find(
      (s) => s.id === "sec_plumbers_pricing",
    )!;
    if (pricing.type === "pricing") {
      pricing.content.plans[0]!.button = {
        label: "Book a Call-out",
        target: { kind: "page", pageId: "page_contact" },
      };
    }
    // A section the team added by hand, after the prices.
    plumbers.sections.splice(2, 0, {
      id: "sec_team_note",
      type: "custom",
      variant: "default",
      content: { blocks: [{ kind: "text", body: "Ask for Dan." }] },
      media: [],
      visible: true,
    } as SiteSpec["pages"][number]["sections"][number]);

    const { spec } = await importDirectoryAgain(
      siteSpecSchema.parse(worked),
      first.site,
    );
    expect(spec.pages.map((p) => [p.id, p.slug])).toEqual(
      first.spec.pages.map((p) => [p.id, p.slug]),
    );
    const next = spec.pages.find((p) => p.id === "page_plumbers")!;
    expect(next.sections.map((s) => [s.id, s.visible])).toEqual([
      ["sec_plumbers_custom", false],
      ["sec_plumbers_pricing", true],
      ["sec_team_note", true],
      ["sec_plumbers_footer", true],
    ]);
    const nextPricing = next.sections[1]!;
    if (nextPricing.type !== "pricing") throw new Error("not pricing");
    expect(nextPricing.content.plans[0]).toMatchObject({
      name: "Call-out",
      button: { label: "Book a Call-out" },
    });
    expect(spec.navigation.header.map((l) => l.label)).toEqual(
      first.spec.navigation.header.map((l) => l.label),
    );
  });

  it("never gives a new page the address of the stored blog's post, list or category pages", async () => {
    const first = await directoryStored();
    // The team removed the plumbers page, put the blog on home and wrote a
    // post at /plumbers, then a category page at /category/news and a
    // second list page at /page/2.
    const worked = structuredClone(first.spec) as SiteSpec;
    worked.pages = worked.pages.filter((p) => p.id !== "page_plumbers");
    worked.navigation.header = worked.navigation.header.filter(
      (l) => l.target.kind !== "page" || l.target.pageId !== "page_plumbers",
    );
    worked.pages[0]!.sections.splice(
      1,
      0,
      BLOG_LIST as SiteSpec["pages"][number]["sections"][number],
    );
    worked.blog = siteSpecSchema.shape.blog.parse({
      posts: [post("plumbers", "News"), post("opening-day")],
      settings: { postsPerPage: 1, categories: ["News"] },
    });
    const { spec } = await importDirectoryAgain(
      siteSpecSchema.parse(worked),
      first.site,
      directoryAnswer({ page_plumbers: "page_plumbers-2" }),
    );
    const slugs = spec.pages.map((p) => p.slug);
    expect(slugs).toContain("plumbers-2");
    expect(slugs).not.toContain("plumbers");
    // The blog and its list stay as the team made them.
    expect(spec.blog).toEqual(worked.blog);
    expect(spec.pages[0]!.sections.map((s) => s.id)).toContain("sec_team_blog");
  });

  it("removes a stored redirect whose address is now a page, so it cannot hide the page", async () => {
    const first = await directoryStored();
    // As a site imported before P8.7 was saved: /plumbers was "not used" and
    // redirected home, and there was no plumbers page.
    const worked = structuredClone(first.spec) as SiteSpec;
    worked.pages = worked.pages.filter((p) => p.id !== "page_plumbers");
    worked.navigation.header = worked.navigation.header.filter(
      (l) => l.target.kind !== "page" || l.target.pageId !== "page_plumbers",
    );
    worked.redirects = [
      ...worked.redirects,
      { from: "/plumbers", to: "/" },
      { from: "/old-offers", to: "/faq" },
    ];
    const { spec, out } = await importDirectoryAgain(
      siteSpecSchema.parse(worked),
      first.site,
    );
    expect(spec.pages.map((p) => p.slug)).toContain("plumbers");
    expect(spec.redirects.map((r) => r.from)).not.toContain("/plumbers");
    // The team's other redirects stay.
    expect(spec.redirects).toContainEqual({ from: "/old-offers", to: "/faq" });
    expect(out.notes).toContain(NOTES.redirectsHidingPages(1));
  });
});

describe("blogAddresses", () => {
  it("lists the post, list and category pages of the stored blog, under its page and at the top", () => {
    const { spec } = { spec: siteSpecSchema.parse(stored) };
    const withBlog = structuredClone(spec) as SiteSpec;
    const about = withBlog.pages.find((p) => p.slug === "about")!;
    about.sections.unshift(
      BLOG_LIST as SiteSpec["pages"][number]["sections"][number],
    );
    withBlog.blog = siteSpecSchema.shape.blog.parse({
      posts: [
        post("first", "News"),
        post("second"),
        { ...post("draft"), status: "draft" },
      ],
      settings: { postsPerPage: 1, categories: ["News", "Empty"] },
    });
    expect([...blogAddresses(siteSpecSchema.parse(withBlog))].sort()).toEqual(
      [
        "about/first",
        "about/second",
        "about/page/2",
        "about/category/news",
        // At the top too: the blog's list moves to home when its page goes.
        "first",
        "second",
        "page/2",
        "category/news",
      ].sort(),
    );
  });

  it("is empty when no page shows the blog", () => {
    expect(blogAddresses(stored)).toEqual([]);
  });
});

describe("mergeRedirects", () => {
  it("drops a stored redirect from a page's own address, ignoring case, and keeps the rest", () => {
    const spec = siteSpecSchema.parse({
      ...stored,
      redirects: [
        { from: "/About", to: "/" },
        { from: "/old", to: "/about" },
      ],
    });
    expect(mergeRedirects(spec, [{ from: "/menu", to: "/services" }])).toEqual([
      { from: "/old", to: "/about" },
      { from: "/menu", to: "/services" },
    ]);
  });
});

describe("importSiteAgain: how long the AI gets", () => {
  it("a service on this machine may still be writing after five minutes", async () => {
    let looked = 0;
    const out = await importSiteAgain(
      deps({
        ai: { client: Object.assign(ai(), { local: true }) },
        clock: () => (looked++ === 0 ? 0 : 300_000),
      }),
      again(),
    );
    expect(out.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// X.11: legal pages
// ---------------------------------------------------------------------------

describe("importSiteAgain: legal pages (X.11)", () => {
  const block = (id: string, body: string) => ({
    id,
    type: "custom",
    variant: "default",
    visible: true,
    media: [],
    content: { blocks: [{ kind: "text", body }] },
  });

  /** The team's site with a privacy page added by hand, linked from both menus. */
  function withPrivacyPage(): SiteSpec {
    return siteSpecSchema.parse({
      ...stored,
      pages: [
        ...stored.pages,
        {
          id: "page_privacy",
          slug: "privacy",
          title: "Privacy Notice",
          seo: { noIndex: true },
          sections: [block("sec_hand_privacy", "The client's own words.")],
        },
      ],
      navigation: {
        header: [
          ...stored.navigation.header,
          {
            label: "Privacy",
            target: { kind: "page", pageId: "page_privacy" },
          },
        ],
        footer: [
          {
            label: "Privacy Notice",
            target: { kind: "page", pageId: "page_privacy" },
          },
        ],
      },
    });
  }

  it("keeps a hand-added legal page whole, with its menu links, and says so", async () => {
    stored = withPrivacyPage();
    const out = await importSiteAgain(deps(), again());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const [, saved] = repo.save.mock.calls[0] as unknown as [
      unknown,
      { spec: SiteSpec },
    ];
    expect(saved.spec.pages.find((p) => p.id === "page_privacy")).toEqual(
      stored.pages.find((p) => p.id === "page_privacy"),
    );
    // Not moved onto another page as well.
    expect(
      saved.spec.pages
        .flatMap((p) => p.sections)
        .filter((s) => s.id === "sec_hand_privacy"),
    ).toHaveLength(1);
    expect(saved.spec.navigation.header.at(-1)).toEqual(
      stored.navigation.header.at(-1),
    );
    expect(saved.spec.navigation.footer).toEqual(stored.navigation.footer);
    expect(out.notes).toContain(NOTES.legalKept(1, "/privacy"));
  });

  it("leaves out only a section of a kept page whose link would break, and says so", async () => {
    const base = withPrivacyPage();
    const gone = {
      id: "page_gone",
      slug: "old-offers",
      title: "Old offers",
      sections: [],
    };
    const button = {
      id: "sec_hand_cta",
      type: "cta",
      variant: "banner",
      visible: true,
      media: [],
      content: {
        heading: "Offers",
        primaryButton: {
          label: "See Offers",
          target: { kind: "page", pageId: "page_gone" },
        },
      },
    };
    stored = siteSpecSchema.parse({
      ...base,
      pages: [
        ...base.pages.map((p) =>
          p.id === "page_privacy"
            ? { ...p, sections: [...p.sections, button] }
            : p,
        ),
        gone,
      ],
    });
    const out = await importSiteAgain(deps(), again());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const [, saved] = repo.save.mock.calls[0] as unknown as [
      unknown,
      { spec: SiteSpec },
    ];
    const kept = saved.spec.pages.find((p) => p.id === "page_privacy")!;
    expect(kept.sections.map((s) => s.id)).toEqual(["sec_hand_privacy"]);
    expect(out.notes).toContain(notKeptWarning("cta", "Privacy Notice"));
  });

  it("does not open the old site's legal page, and adds no redirect for it", async () => {
    const routes = bakeryRoutes();
    routes[`${WWW}/`] = html(
      HOME.replace(
        "</body>",
        '<footer><a href="/privacy-policy">Privacy</a></footer></body>',
      ),
    );
    routes[`${WWW}/privacy-policy`] = html("<p>Old privacy text.</p>");
    const net = network(routes);
    const out = await readSiteAgain(deps({ network: net }), {
      siteId: SITE_ID,
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(net.calls.map((c) => c.url)).not.toContain(`${WWW}/privacy-policy`);
    expect(out.notes).toContain(NOTES.legal(1, "/privacy-policy"));

    const done = await importSiteAgain(deps(), again({ site: out.site }));
    expect(done.ok).toBe(true);
    const [, saved] = repo.save.mock.calls[0] as unknown as [
      unknown,
      { spec: SiteSpec },
    ];
    expect(saved.spec.redirects.map((r) => r.from)).not.toContain(
      "/privacy-policy",
    );
  });
});
