import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MEDIA_BUCKET } from "@/crm/media/paths";
import { importSiteAgain, readSiteAgain } from "@/crm/site-import/again";
import { importSite, readSite, type ImportDeps } from "@/crm/site-import/run";
import {
  getSite,
  getVersion,
  listVersions,
  saveSite,
} from "@/crm/site-repository";
import type { SiteExtract } from "@/scrape";
import { DEFAULT_TEMPLATE, suggestScrapedStyle, type SiteSpec } from "@/spec";
import type { Database } from "@/types/database.types";
import {
  ABOUT,
  CONTACT,
  DIRECTORY_PAGES,
  HOME,
  MENU,
} from "../ai/scrape-helpers";
import {
  ORG_IDS,
  PERSONAS,
  setupRlsFixture,
  signInAs,
  teardownRlsFixture,
  userId,
  type PersonaKey,
} from "../helpers/rls";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceClient, supabaseConfig, withPg } from "../helpers/supabase";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import { jpeg, png } from "../scrape/image-bytes";
import { publicResolver, routeFetch, type FakeRoute } from "../scrape/net";

// P7.11 against the real local database: Import Again saves the NEXT version
// of a URL site on its base version, keeps the team's work (the tokens the
// team set, the pictures, the redirects), leaves every earlier version as it
// was, and logs one request of kind `all` on the site. A stale base version
// is a conflict and saves nothing. Who may, for every role: an administrator
// and an assigned team member may; a team member not on the site's project
// and a client may not, and another organisation does not find the site.

const A = ORG_IDS.A;
const B = ORG_IDS.B;
const fixtures = new SiteFixtures();
const db = serviceClient() as unknown as SupabaseClient<Database>;
let project: string;
let unassigned: string;

const WWW = "https://www.fennel.example";
const html = (body: string): FakeRoute => ({ type: "text/html", body });
const routes: Record<string, FakeRoute> = {
  "http://fennel.example/": { status: 301, location: `${WWW}/` },
  [`${WWW}/`]: html(HOME),
  [`${WWW}/about-us`]: html(ABOUT),
  [`${WWW}/menu`]: html(MENU),
  [`${WWW}/contact`]: html(CONTACT),
  [`${WWW}/img/logo.png`]: { type: "image/png", body: png(200, 80) },
  [`${WWW}/img/loaf.jpg`]: { type: "image/jpeg", body: jpeg(1200, 800) },
  [`${WWW}/img/oven.jpg`]: { type: "image/jpeg", body: jpeg(800, 600) },
  // P8.7b: a site with pages of other kinds.
  ...Object.fromEntries(
    Object.entries(DIRECTORY_PAGES).map(([path, body]) => [
      `https://northside.example${path}`,
      html(body),
    ]),
  ),
};

function network() {
  const fake = routeFetch(routes);
  return { fetch: fake.fetch, resolve: publicResolver, calls: fake.calls };
}

async function depsFor(
  who: PersonaKey,
  over: Partial<ImportDeps> = {},
): Promise<ImportDeps & { network: ReturnType<typeof network> }> {
  const org = PERSONAS[who].org === "A" ? A : B;
  return {
    actor: {
      db,
      organisationId: org,
      projectId: project,
      authorId: userId(who),
    },
    personDb: (await signInAs(who)) as unknown as SupabaseClient<Database>,
    ai: {
      client: createMockClaude([loadClaudeFixture("scrape-mapping-bakery")]),
    },
    apiUrl: supabaseConfig().apiUrl,
    retryDelayMs: 0,
    sleep: async () => undefined,
    ...over,
    network: network(),
  };
}

let siteId: string;
let extract: SiteExtract;
const TEAM_PRIMARY = "#7c2d12";
const storedPaths: string[] = [];

const usageRows = async (site: string) =>
  withPg(async (pg) => {
    const { rows } = await pg.query<{ kind: string; calls: number }>(
      "select kind, calls from public.ai_usage where site_id = $1 order by started_at",
      [site],
    );
    return rows;
  });

const versionsOf = async () =>
  (await listVersions(db, { organisationId: A, siteId })).map((v) => v.version);

const specAt = async (version: number): Promise<SiteSpec> =>
  (await getVersion(db, { organisationId: A, siteId, version })).spec;

beforeAll(async () => {
  await setupRlsFixture();
  await withPg(async (pg) => {
    for (const [key, id] of Object.entries(ORG_IDS)) {
      await pg.query(
        "insert into public.organisations (id, name) values ($1, $2)",
        [id, `Import again test ${key}`],
      );
    }
    for (const p of Object.values(PERSONAS)) {
      await pg.query(
        "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, $3)",
        [ORG_IDS[p.org], userId(p.key), p.role],
      );
    }
  });
  project = await fixtures.project(A);
  unassigned = await fixtures.project(A);
  await withPg(async (pg) => {
    for (const who of ["team", "client"] as const) {
      await pg.query(
        "insert into public.project_assignments (organisation_id, project_id, user_id) values ($1, $2, $3)",
        [A, project, userId(who)],
      );
    }
  });

  // Version 1: the first import. Version 2: the team changes the brand colour
  // and a redirect.
  const deps = await depsFor("admin");
  const read = await readSite(deps, { address: "http://fennel.example/" });
  if (!read.ok) throw new Error(`read failed: ${read.failure.code}`);
  extract = read.site;
  const first = await importSite(deps, {
    address: read.address,
    site: read.site,
    style: suggestScrapedStyle(read.site, DEFAULT_TEMPLATE).choice,
  });
  if (!first.ok) throw new Error(`import failed: ${first.failure.code}`);
  siteId = first.siteId;
  const v1 = await specAt(1);
  for (const item of v1.mediaLibrary) {
    if (item.kind !== "image") continue;
    storedPaths.push(
      new URL(item.url).pathname.split(`/object/public/${MEDIA_BUCKET}/`)[1]!,
    );
  }
  await saveSite(db, {
    organisationId: A,
    siteId,
    baseVersion: 1,
    authorId: userId("team"),
    spec: {
      ...v1,
      design: {
        ...v1.design,
        tokens: {
          ...v1.design.tokens,
          colors: { ...v1.design.tokens.colors, primary: TEAM_PRIMARY },
        },
      },
      redirects: [{ from: "/about-us", to: "/contact" }],
    },
    changeSummary: "Team changes",
  });
}, 120_000);

afterAll(async () => {
  if (storedPaths.length) {
    await serviceClient().storage.from(MEDIA_BUCKET).remove(storedPaths);
  }
  await fixtures.cleanup();
  await withPg(async (pg) => {
    await pg.query(
      "delete from public.memberships where organisation_id = any($1)",
      [[A, B]],
    );
    await pg.query("delete from public.organisations where id = any($1)", [
      [A, B],
    ]);
  });
  await teardownRlsFixture();
}, 120_000);

describe("Import Again against the real database", () => {
  it.each(["admin", "team"] as const)(
    "%s imports the site again: the next version, earlier versions unchanged, the team's work kept, usage kind all",
    async (who) => {
      const before = await versionsOf();
      const latest = Math.max(...before);
      const earlier = await Promise.all(before.map(specAt));
      const usageBefore = (await usageRows(siteId)).length;

      const deps = await depsFor(who);
      const read = await readSiteAgain(deps, { siteId });
      if (!read.ok) throw new Error(`read failed: ${read.failure.code}`);
      const out = await importSiteAgain(deps, {
        siteId,
        baseVersion: latest,
        site: read.site,
      });
      if (!out.ok) throw new Error(`import failed: ${out.failure.code}`);
      expect(out.version).toBe(latest + 1);

      const site = await getSite(db, { organisationId: A, siteId });
      expect(site.current.version).toBe(latest + 1);
      const spec = site.current.spec;
      expect(spec.design.tokens.colors.primary).toBe(TEAM_PRIMARY);
      expect(spec.source).toEqual({
        origin: "url",
        sourceUrl: "http://fennel.example/",
      });
      expect(spec.mediaLibrary).toEqual(earlier.at(-1)!.mediaLibrary);
      expect(spec.redirects).toEqual([
        { from: "/about-us", to: "/contact" },
        { from: "/menu", to: "/services" },
      ]);
      expect(spec.meta.updatedBy).toBe(userId(who));

      // Earlier versions are as they were.
      for (const [i, version] of before.entries()) {
        expect(await specAt(version)).toEqual(earlier[i]);
      }
      const history = await listVersions(db, { organisationId: A, siteId });
      expect(history.find((v) => v.version === latest + 1)!.changeSummary).toBe(
        "Imported again from fennel.example",
      );

      const rows = await usageRows(siteId);
      expect(rows).toHaveLength(usageBefore + 1);
      expect(rows.at(-1)).toMatchObject({ kind: "all", calls: 1 });
    },
  );

  it("is a conflict on a stale base version: nothing saved", async () => {
    const before = await versionsOf();
    const out = await importSiteAgain(await depsFor("admin"), {
      siteId,
      baseVersion: 1,
      site: extract,
    });
    expect(out.ok ? "ok" : out.failure.code).toBe("conflict");
    expect(await versionsOf()).toEqual(before);
  });

  it("refuses a team member who is not on the site's project, and a client: nothing read, saved or counted", async () => {
    await withPg(async (pg) => {
      await pg.query(
        "delete from public.project_assignments where project_id = $1 and user_id = $2",
        [project, userId("team")],
      );
      await pg.query(
        "insert into public.project_assignments (organisation_id, project_id, user_id) values ($1, $2, $3)",
        [A, unassigned, userId("team")],
      );
    });
    try {
      for (const who of ["team", "client"] as const) {
        const before = await versionsOf();
        const usageBefore = (await usageRows(siteId)).length;
        const deps = await depsFor(who);
        const read = await readSiteAgain(deps, { siteId });
        expect(read.ok ? "ok" : read.failure.code).toBe("not_allowed");
        const out = await importSiteAgain(deps, {
          siteId,
          baseVersion: Math.max(...before),
          site: extract,
        });
        expect(out.ok ? "ok" : out.failure.code).toBe("not_allowed");
        expect(deps.network.calls).toHaveLength(0);
        expect(await versionsOf()).toEqual(before);
        expect((await usageRows(siteId)).length).toBe(usageBefore);
      }
    } finally {
      await withPg(async (pg) => {
        await pg.query(
          "insert into public.project_assignments (organisation_id, project_id, user_id) values ($1, $2, $3) on conflict do nothing",
          [A, project, userId("team")],
        );
      });
    }
  });

  it("another organisation does not find the site", async () => {
    const before = await versionsOf();
    const deps = await depsFor("outsider");
    const read = await readSiteAgain(deps, { siteId });
    expect(read.ok ? "ok" : read.failure.code).toBe("site_not_found");
    const out = await importSiteAgain(deps, {
      siteId,
      baseVersion: Math.max(...before),
      site: extract,
    });
    expect(out.ok ? "ok" : out.failure.code).toBe("site_not_found");
    expect(deps.network.calls).toHaveLength(0);
    expect(await versionsOf()).toEqual(before);
  });
});

describe("Import Again of a site with pages of other kinds (P8.7b)", () => {
  it("saves the next version with every page, the team's work on a page of its own kept, earlier versions unchanged", async () => {
    const directoryAi = () => ({
      client: createMockClaude([loadClaudeFixture("scrape-mapping-directory")]),
    });
    const deps = await depsFor("admin", { ai: directoryAi() });
    const read = await readSite(deps, {
      address: "https://northside.example/",
    });
    if (!read.ok) throw new Error(`read failed: ${read.failure.code}`);
    const first = await importSite(deps, {
      address: read.address,
      site: read.site,
      style: suggestScrapedStyle(read.site, DEFAULT_TEMPLATE).choice,
    });
    if (!first.ok) throw new Error(`import failed: ${first.failure.code}`);
    const id = first.siteId;
    const at = async (version: number) =>
      (await getVersion(db, { organisationId: A, siteId: id, version })).spec;
    const v1 = await at(1);
    // Version 2: the team hides the plumbers' text.
    await saveSite(db, {
      organisationId: A,
      siteId: id,
      baseVersion: 1,
      authorId: userId("team"),
      spec: {
        ...v1,
        pages: v1.pages.map((page) => ({
          ...page,
          sections: page.sections.map((s) =>
            s.id === "sec_plumbers_custom" ? { ...s, visible: false } : s,
          ),
        })),
      },
      changeSummary: "Team changes",
    });
    const v2 = await at(2);

    const again = await depsFor("team", { ai: directoryAi() });
    const reread = await readSiteAgain(again, { siteId: id });
    if (!reread.ok) throw new Error(`read failed: ${reread.failure.code}`);
    const out = await importSiteAgain(again, {
      siteId: id,
      baseVersion: 2,
      site: reread.site,
    });
    if (!out.ok) throw new Error(`import failed: ${out.failure.code}`);
    expect(out.version).toBe(3);
    const v3 = await at(3);
    expect(v3.pages.map((p) => p.slug)).toEqual(v1.pages.map((p) => p.slug));
    expect(v3.navigation.header).toEqual(v1.navigation.header);
    const plumbers = v3.pages.find((p) => p.slug === "plumbers")!;
    expect(
      plumbers.sections.find((s) => s.id === "sec_plumbers_custom")!.visible,
    ).toBe(false);
    expect(v3.redirects).toEqual(v1.redirects);
    expect(await at(1)).toEqual(v1);
    expect(await at(2)).toEqual(v2);
  });
});
