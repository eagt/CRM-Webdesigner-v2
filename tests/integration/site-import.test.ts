import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MEDIA_BUCKET } from "@/crm/media/paths";
import { importSite, readSite, type ImportDeps } from "@/crm/site-import/run";
import { getSite, listVersions } from "@/crm/site-repository";
import type { SiteExtract } from "@/scrape";
import {
  DEFAULT_TEMPLATE,
  scrapedStyleTokens,
  suggestScrapedStyle,
  type ScrapedStyleChoice,
} from "@/spec";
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

// P7.10 against the real local database and media bucket: an import saves
// version 1 of a new site in the person's project, its pictures are written
// with the person's OWN client (so the bucket's policies decide), and the
// usage log is finished with the new site. Who may import, for every role:
// an administrator and an assigned team member may; a team member who is not
// on the project and a client may not, and nothing is read, stored or saved
// for them. The site is a fake network (no real site) and the AI a mock.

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
  return {
    actor: {
      db,
      organisationId: A,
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

/** The bakery as the read step gives it (read as the administrator). */
let read: { address: string; site: SiteExtract };
const style = (): ScrapedStyleChoice => ({
  ...suggestScrapedStyle(read.site, DEFAULT_TEMPLATE).choice,
  brandColor: "#0f766e",
});

const usageRows = async (projectId: string) =>
  withPg(async (pg) => {
    const { rows } = await pg.query<{
      kind: string;
      site_id: string | null;
      calls: number;
      finished_at: string | null;
    }>(
      "select kind, site_id, calls, finished_at from public.ai_usage where project_id = $1 order by started_at",
      [projectId],
    );
    return rows;
  });

const sitesIn = async (projectId: string) =>
  withPg(async (pg) => {
    const { rows } = await pg.query<{ id: string }>(
      "select id from public.sites where project_id = $1",
      [projectId],
    );
    return rows.map((r) => r.id);
  });

const storedPaths: string[] = [];

beforeAll(async () => {
  await setupRlsFixture();
  await withPg(async (pg) => {
    for (const [key, id] of Object.entries(ORG_IDS)) {
      await pg.query(
        "insert into public.organisations (id, name) values ($1, $2)",
        [id, `Site import test ${key}`],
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
  // The team member is on the first project only; the client too (a client
  // still may not import).
  await withPg(async (pg) => {
    for (const who of ["team", "client"] as const) {
      await pg.query(
        "insert into public.project_assignments (organisation_id, project_id, user_id) values ($1, $2, $3)",
        [A, project, userId(who)],
      );
    }
  });
  const out = await readSite(await depsFor("admin"), {
    address: "http://fennel.example/",
  });
  if (!out.ok) throw new Error(`read failed: ${out.failure.code}`);
  read = { address: out.address, site: out.site };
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

describe("importSite against the real database and bucket", () => {
  it.each(["admin", "team"] as const)(
    "%s imports the site: version 1 in their project, pictures in the bucket, usage logged",
    async (who) => {
      const before = await sitesIn(project);
      const chosen = style();
      const deps = await depsFor(who);
      const out = await importSite(deps, { ...read, style: chosen });
      if (!out.ok) throw new Error(`import failed: ${out.failure.code}`);
      expect(out.version).toBe(1);
      expect(await sitesIn(project)).toEqual(
        expect.arrayContaining([...before, out.siteId]),
      );

      const site = await getSite(db, { organisationId: A, siteId: out.siteId });
      expect(site.projectId).toBe(project);
      const spec = site.current.spec;
      expect(spec.meta.updatedBy).toBe(userId(who));
      expect(spec.source).toEqual({
        origin: "url",
        sourceUrl: "http://fennel.example/",
      });
      expect(spec.design.tokens).toEqual(
        scrapedStyleTokens(chosen, DEFAULT_TEMPLATE).tokens,
      );
      expect(spec.redirects).toEqual([
        { from: "/about-us", to: "/about" },
        { from: "/menu", to: "/services" },
      ]);
      const [first] = await listVersions(db, {
        organisationId: A,
        siteId: out.siteId,
      });
      expect(first!.changeSummary).toBe("Imported from fennel.example");

      // The pictures are in the bucket under this organisation, served publicly.
      expect(spec.mediaLibrary).toHaveLength(3);
      for (const item of spec.mediaLibrary) {
        if (item.kind !== "image")
          throw new Error("An import stores pictures only");
        const path = new URL(item.url).pathname.split(
          `/object/public/${MEDIA_BUCKET}/`,
        )[1]!;
        storedPaths.push(path);
        expect(path.startsWith(`org/${A}/`)).toBe(true);
        expect((await fetch(item.url)).status).toBe(200);
      }

      const rows = await usageRows(project);
      const row = rows.find((r) => r.site_id === out.siteId);
      expect(row).toMatchObject({ kind: "create", calls: 1 });
      expect(row!.finished_at).not.toBeNull();
    },
  );

  it("saves every page read of a site with pages of other kinds, each in the header (P8.7)", async () => {
    const deps = await depsFor("admin", {
      ai: {
        client: createMockClaude([
          loadClaudeFixture("scrape-mapping-directory"),
        ]),
      },
    });
    const readOut = await readSite(deps, {
      address: "https://northside.example/",
    });
    if (!readOut.ok) throw new Error(`read failed: ${readOut.failure.code}`);
    const out = await importSite(deps, {
      address: readOut.address,
      site: readOut.site,
      style: suggestScrapedStyle(readOut.site, DEFAULT_TEMPLATE).choice,
    });
    if (!out.ok) throw new Error(`import failed: ${out.failure.code}`);
    expect(out.version).toBe(1);
    const spec = (await getSite(db, { organisationId: A, siteId: out.siteId }))
      .current.spec;
    expect(spec.pages.map((p) => [p.slug, p.title])).toEqual([
      ["", "Home"],
      ["about", "About"],
      ["faq", "FAQ"],
      ["plumbers", "Plumbers"],
      ["electricians", "Electricians"],
      ["areas-we-cover", "Areas We Cover"],
      ["home-2", "Welcome back"],
      ["contact", "Contact"],
    ]);
    expect(spec.navigation.header.map((l) => l.label)).toEqual(
      spec.pages.map((p) => p.title),
    );
    expect(spec.redirects).toEqual([
      { from: "/Areas_We_Cover.html", to: "/areas-we-cover" },
      { from: "/home", to: "/home-2" },
      { from: "/photos", to: "/" },
    ]);
    expect(out.notes.join(" ")).toContain("https://northside.example/photos");
  });

  it("refuses a team member who is not on the project: nothing read, stored, saved or counted", async () => {
    const deps = await depsFor("team", {
      actor: {
        db,
        organisationId: A,
        projectId: unassigned,
        authorId: userId("team"),
      },
    });
    const readOut = await readSite(deps, { address: "http://fennel.example/" });
    expect(readOut.ok ? "ok" : readOut.failure.code).toBe("not_allowed");
    const out = await importSite(deps, { ...read, style: style() });
    expect(out.ok ? "ok" : out.failure.code).toBe("not_allowed");
    expect(deps.network.calls).toHaveLength(0);
    expect(await sitesIn(unassigned)).toEqual([]);
    expect(await usageRows(unassigned)).toEqual([]);
  });

  it("refuses a client, even one on the project", async () => {
    const before = await sitesIn(project);
    const rowsBefore = (await usageRows(project)).length;
    const deps = await depsFor("client");
    const readOut = await readSite(deps, { address: "http://fennel.example/" });
    expect(readOut.ok ? "ok" : readOut.failure.code).toBe("not_allowed");
    const out = await importSite(deps, { ...read, style: style() });
    expect(out.ok ? "ok" : out.failure.code).toBe("not_allowed");
    expect(deps.network.calls).toHaveLength(0);
    expect(await sitesIn(project)).toEqual(before);
    expect((await usageRows(project)).length).toBe(rowsBefore);
  });

  it("writes pictures with the person's own client: another organisation's session cannot write here", async () => {
    // The administrator of A is asking, but the storage client is B's
    // administrator: the bucket's policies refuse every write, the pictures
    // are skipped, and the site is still saved (without them).
    const deps = await depsFor("admin", {
      personDb: (await signInAs(
        "outsider",
      )) as unknown as SupabaseClient<Database>,
    });
    const out = await importSite(deps, { ...read, style: style() });
    if (!out.ok) throw new Error(`import failed: ${out.failure.code}`);
    const site = await getSite(db, { organisationId: A, siteId: out.siteId });
    expect(site.current.spec.mediaLibrary).toEqual([]);
    expect(out.notes.some((n) => /could not be copied/.test(n))).toBe(true);
  });
});
