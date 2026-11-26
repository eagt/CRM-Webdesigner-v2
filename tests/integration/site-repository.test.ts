import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createSite,
  getSite,
  getVersion,
  listVersions,
  restoreVersion,
  saveSite,
} from "@/crm/site-repository";
import { SiteRepositoryError, type SiteErrorCode } from "@/crm/sites";
import { setupRlsFixture, signInAs, teardownRlsFixture } from "../helpers/rls";
import { AGENCY_ID, SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, supabaseConfig, withPg } from "../helpers/supabase";
import { failure, inRolledBackTx } from "../helpers/transaction";
import { at, brokenSpec, validSpec } from "../spec/helpers";

// P1.6: the spec repository against the real local database.
//
// These tests go through the API, so their writes are committed. `fixtures`
// removes them again in `afterAll` (see `SiteFixtures`), so other files still
// see a freshly reset database. Tests that need no API use `inRolledBackTx`.

const fixtures = new SiteFixtures();
const db = serviceDb();

let project: string;
let author: string;
let otherOrg: string;
let otherProject: string;

beforeAll(async () => {
  project = await fixtures.project();
  author = await fixtures.author();
  otherOrg = await fixtures.organisation();
  otherProject = await fixtures.project(otherOrg);
});
afterAll(() => fixtures.cleanup());

async function rejection(
  fn: () => Promise<unknown>,
  code: SiteErrorCode,
): Promise<SiteRepositoryError> {
  const error = await fn().then(
    () => {
      throw new Error(`Expected a ${code} error, but it succeeded`);
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SiteRepositoryError);
  expect((error as SiteRepositoryError).code).toBe(code);
  return error as SiteRepositoryError;
}

/** A new site in the agency's project, with version 1 saved. */
function newSite(overrides: { spec?: unknown; changeSummary?: string } = {}) {
  return createSite(db, {
    organisationId: AGENCY_ID,
    projectId: project,
    spec: overrides.spec ?? validSpec(),
    authorId: author,
    changeSummary: overrides.changeSummary,
  });
}

/** The current spec of a site, edited by `edit`, ready to pass to `saveSite`. */
async function edited(
  siteId: string,
  edit: (spec: Record<string, unknown>) => void,
) {
  const site = await getSite(db, { organisationId: AGENCY_ID, siteId });
  const spec = structuredClone(site.current.spec) as unknown as Record<
    string,
    unknown
  >;
  edit(spec);
  return { spec, baseVersion: site.current.version };
}

/** Rows of `site_versions` straight from the table, in version order. */
async function rawRows(siteId: string) {
  const { rows } = await withPg((pg) =>
    pg.query(
      `select version, spec, author_id, change_summary, created_at
       from public.site_versions where site_id = $1 order by version`,
      [siteId],
    ),
  );
  return rows;
}

async function siteCount(projectId: string) {
  const { rows } = await withPg((pg) =>
    pg.query(
      "select count(*)::int as n from public.sites where project_id = $1",
      [projectId],
    ),
  );
  return rows[0].n as number;
}

describe("createSite", () => {
  it("creates the site and its version 1, with the spec stamped, and getSite reads it back", async () => {
    const created = await newSite({ changeSummary: "First draft" });

    expect(created.current.version).toBe(1);
    expect(created.current.spec.meta).toMatchObject({
      id: created.id,
      version: 1,
      updatedBy: author,
    });

    const read = await getSite(db, {
      organisationId: AGENCY_ID,
      siteId: created.id,
    });
    expect(read).toMatchObject({
      id: created.id,
      organisationId: AGENCY_ID,
      projectId: project,
      current: { version: 1, authorId: author, changeSummary: "First draft" },
    });
    expect(read.current.spec).toEqual(created.current.spec);
    expect(new Date(read.createdAt).getTime()).toBe(
      new Date(read.current.createdAt).getTime(),
    );
    expect(await rawRows(created.id)).toHaveLength(1);
  });

  it("creates two sites with different ids from the same spec", async () => {
    const spec = validSpec();
    const [a, b] = await Promise.all([newSite({ spec }), newSite({ spec })]);
    expect(a.id).not.toBe(b.id);
    expect(a.current.spec.meta.id).toBe(a.id);
    expect(b.current.spec.meta.id).toBe(b.id);
  });

  it("rejects an invalid spec and writes nothing", async () => {
    const before = await siteCount(project);
    const error = await rejection(
      () =>
        newSite({
          spec: brokenSpec((s) => {
            s.pages = [];
          }),
        }),
      "invalid",
    );
    expect(error.issues.length).toBeGreaterThan(0);
    expect(await siteCount(project)).toBe(before);
  });

  it("leaves no site behind when version 1 is refused (one transaction)", async () => {
    // Valid for the schema, but over the database's 2 MiB cap: the version
    // insert fails after the site insert has succeeded.
    const huge = brokenSpec((s) => {
      s.blog = {
        posts: [
          {
            id: "post_1",
            slug: "post-1",
            title: "Long",
            date: "2026-11-26",
            author: "A",
            tags: [],
            excerpt: "",
            body: "x".repeat(2 * 1024 * 1024 + 1),
            status: "draft",
          },
        ],
        settings: { postsPerPage: 10, categories: [] },
      };
    });
    const before = await siteCount(project);
    await rejection(() => newSite({ spec: huge }), "invalid");
    expect(await siteCount(project)).toBe(before);
  });

  it("is not_found, and writes nothing, for an author that is not a user", async () => {
    const before = await siteCount(project);
    const error = await rejection(
      () =>
        createSite(db, {
          organisationId: AGENCY_ID,
          projectId: project,
          spec: validSpec(),
          authorId: randomUUID(),
        }),
      "not_found",
    );
    expect(error.message).toMatch(/author/);
    expect(await siteCount(project)).toBe(before);
  });

  it("is not_found for a project that does not exist, or belongs to another organisation", async () => {
    for (const projectId of [randomUUID(), otherProject]) {
      await rejection(
        () =>
          createSite(db, {
            organisationId: AGENCY_ID,
            projectId,
            spec: validSpec(),
            authorId: author,
          }),
        "not_found",
      );
    }
    expect(await siteCount(otherProject)).toBe(0);
  });

  it("the database function itself is atomic: a refused version 1 rolls the site back", async () => {
    await inRolledBackTx(async (pg) => {
      const projectId = randomUUID();
      const userId = randomUUID();
      await pg.query("insert into auth.users (id) values ($1)", [userId]);
      await pg.query(
        "insert into public.projects (id, organisation_id, name) values ($1, $2, 'P')",
        [projectId, AGENCY_ID],
      );
      const siteId = randomUUID();
      // meta.version is 2, but the function writes version 1.
      const spec = JSON.stringify({ schemaVersion: 1, meta: { version: 2 } });
      const error = await failure(
        pg,
        "select public.create_site($1, $2, $3, $4::jsonb, $5, '')",
        [AGENCY_ID, projectId, siteId, spec, userId],
      );
      expect(error.code).toBe("23514");
      const { rows } = await pg.query(
        "select count(*)::int as n from public.sites where id = $1",
        [siteId],
      );
      expect(rows[0].n).toBe(0);
    });
  });
});

describe("saveSite", () => {
  it("inserts a new version each time, with meta.version equal to the row version", async () => {
    const site = await newSite();
    const v1Rows = await rawRows(site.id);

    const second = await edited(site.id, (s) => {
      at(s, "meta").name = "Second name";
    });
    const saved2 = await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      ...second,
      authorId: author,
      changeSummary: "Renamed",
    });
    expect(saved2).toMatchObject({
      version: 2,
      changeSummary: "Renamed",
      authorId: author,
    });
    expect(saved2.spec.meta).toMatchObject({ version: 2, name: "Second name" });

    const third = await edited(site.id, (s) => {
      at(s, "meta").name = "Third name";
    });
    const saved3 = await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      ...third,
      authorId: author,
    });
    expect(saved3.version).toBe(3);

    const rows = await rawRows(site.id);
    expect(rows.map((r) => r.version)).toEqual([1, 2, 3]);
    for (const row of rows) expect(row.spec.meta.version).toBe(row.version);
    // Version 1 is exactly as it was.
    expect(rows[0]).toEqual(v1Rows[0]);

    const current = await getSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(current.current.version).toBe(3);
    expect(current.current.spec.meta.name).toBe("Third name");
  });

  it("overwrites meta.version, updatedAt and updatedBy the caller sent", async () => {
    const site = await newSite();
    const { spec, baseVersion } = await edited(site.id, (s) => {
      Object.assign(at(s, "meta"), {
        version: 41,
        updatedAt: "2001-01-01T00:00:00.000Z",
        updatedBy: "not_the_author",
      });
    });
    const saved = await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      spec,
      baseVersion,
      authorId: author,
    });
    expect(saved.spec.meta.version).toBe(2);
    expect(saved.spec.meta.updatedBy).toBe(author);
    expect(saved.spec.meta.updatedAt).not.toBe("2001-01-01T00:00:00.000Z");
  });

  it("refuses a stale save with a conflict and writes nothing", async () => {
    const site = await newSite();
    const mine = await edited(site.id, (s) => {
      at(s, "meta").name = "Mine";
    });
    // Someone else saves first.
    const theirs = await edited(site.id, (s) => {
      at(s, "meta").name = "Theirs";
    });
    await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      ...theirs,
      authorId: author,
    });

    const error = await rejection(
      () =>
        saveSite(db, {
          organisationId: AGENCY_ID,
          siteId: site.id,
          ...mine,
          authorId: author,
        }),
      "conflict",
    );
    expect(error).toMatchObject({ baseVersion: 1, currentVersion: 2 });
    expect(await rawRows(site.id)).toHaveLength(2);
    const current = await getSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(current.current.spec.meta.name).toBe("Theirs");
  });

  it("refuses a base version ahead of the site, so version numbers are never skipped", async () => {
    const site = await newSite();
    const { spec } = await edited(site.id, () => {});
    await rejection(
      () =>
        saveSite(db, {
          organisationId: AGENCY_ID,
          siteId: site.id,
          spec,
          baseVersion: 5,
          authorId: author,
        }),
      "conflict",
    );
    expect(await rawRows(site.id)).toHaveLength(1);
  });

  it("gives exactly one winner when several saves start from the same version", async () => {
    const site = await newSite();
    const { spec, baseVersion } = await edited(site.id, () => {});

    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        saveSite(db, {
          organisationId: AGENCY_ID,
          siteId: site.id,
          spec,
          baseVersion,
          authorId: author,
          changeSummary: `writer ${i}`,
        }),
      ),
    );

    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter((r) => r.status === "rejected");
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(5);
    for (const r of lost) {
      expect((r.reason as SiteRepositoryError).code).toBe("conflict");
    }
    const rows = await rawRows(site.id);
    expect(rows.map((r) => r.version)).toEqual([1, 2]);
  });

  it("rejects an invalid spec and writes nothing", async () => {
    const site = await newSite();
    const { spec, baseVersion } = await edited(site.id, (s) => {
      s.pages = [];
    });
    const error = await rejection(
      () =>
        saveSite(db, {
          organisationId: AGENCY_ID,
          siteId: site.id,
          spec,
          baseVersion,
          authorId: author,
        }),
      "invalid",
    );
    expect(error.issues.length).toBeGreaterThan(0);
    expect(await rawRows(site.id)).toHaveLength(1);
  });

  it("rejects a spec that belongs to another site", async () => {
    const [a, b] = await Promise.all([newSite(), newSite()]);
    await rejection(
      () =>
        saveSite(db, {
          organisationId: AGENCY_ID,
          siteId: a.id,
          spec: b.current.spec,
          baseVersion: 1,
          authorId: author,
        }),
      "invalid",
    );
    expect(await rawRows(a.id)).toHaveLength(1);
  });

  it("is not_found for an author that is not a user, and writes nothing", async () => {
    const site = await newSite();
    const { spec, baseVersion } = await edited(site.id, () => {});
    await rejection(
      () =>
        saveSite(db, {
          organisationId: AGENCY_ID,
          siteId: site.id,
          spec,
          baseVersion,
          authorId: randomUUID(),
        }),
      "not_found",
    );
    expect(await rawRows(site.id)).toHaveLength(1);
  });
});

describe("reading a stored spec", () => {
  it("opens a stored version of the current schema", async () => {
    const id = await fixtures.rawSite({
      projectId: project,
      authorId: author,
      versions: [{ version: 1, spec: validSpec() }],
    });
    const site = await getSite(db, { organisationId: AGENCY_ID, siteId: id });
    expect(site.current.spec.schemaVersion).toBe(1);
  });

  // The current schema version is 1, so no older version exists to migrate
  // (the real chain is empty). The migration wiring is tested with a stand-in
  // in tests/crm/site-repository.test.ts, and the runner in
  // tests/spec/migrate.test.ts. When the first real migration lands, add a
  // stored version-1 spec here that reads back as version 2.

  it("is unreadable, not a crash, when the spec does not match the schema", async () => {
    const id = await fixtures.rawSite({
      projectId: project,
      authorId: author,
      // Passes the database's checks (an object, schemaVersion, meta.version).
      versions: [
        { version: 1, spec: { schemaVersion: 1, meta: { version: 1 } } },
      ],
    });
    const error = await rejection(
      () => getSite(db, { organisationId: AGENCY_ID, siteId: id }),
      "unreadable",
    );
    expect(error.migrationCode).toBe("invalid_spec");
    await rejection(
      () =>
        getVersion(db, { organisationId: AGENCY_ID, siteId: id, version: 1 }),
      "unreadable",
    );
  });

  it("is unreadable when the spec is from a newer schema than this code", async () => {
    const id = await fixtures.rawSite({
      projectId: project,
      authorId: author,
      versions: [
        { version: 1, spec: { schemaVersion: 99, meta: { version: 1 } } },
      ],
    });
    const error = await rejection(
      () => getSite(db, { organisationId: AGENCY_ID, siteId: id }),
      "unreadable",
    );
    expect(error.migrationCode).toBe("future_version");
  });

  it("does not let one unreadable old version hide the history", async () => {
    const current = brokenSpec((s) => {
      at(s, "meta").version = 2;
    });
    const id = await fixtures.rawSite({
      projectId: project,
      authorId: author,
      versions: [
        { version: 1, spec: { schemaVersion: 99, meta: { version: 1 } } },
        { version: 2, spec: current },
      ],
    });
    // The current version opens, and so does the list of the history.
    const site = await getSite(db, { organisationId: AGENCY_ID, siteId: id });
    expect(site.current.version).toBe(2);
    const list = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: id,
    });
    expect(list.map((v) => v.version)).toEqual([2, 1]);
  });
});

describe("listVersions", () => {
  it("lists the history newest first, without specs, and honours the limit", async () => {
    const site = await newSite({ changeSummary: "one" });
    for (const summary of ["two", "three", "four"]) {
      const next = await edited(site.id, () => {});
      await saveSite(db, {
        organisationId: AGENCY_ID,
        siteId: site.id,
        ...next,
        authorId: author,
        changeSummary: summary,
      });
    }

    const all = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(all.map((v) => [v.version, v.changeSummary])).toEqual([
      [4, "four"],
      [3, "three"],
      [2, "two"],
      [1, "one"],
    ]);
    expect(all[0]).not.toHaveProperty("spec");
    expect(all[0].authorId).toBe(author);

    const latestTwo = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      limit: 2,
    });
    expect(latestTwo.map((v) => v.version)).toEqual([4, 3]);
  });
});

describe("restoreVersion", () => {
  it("creates a new version from an old one and leaves the history untouched", async () => {
    const site = await newSite({ changeSummary: "launch" });
    const originalName = site.current.spec.meta.name;
    for (const name of ["Second", "Third"]) {
      const next = await edited(site.id, (s) => {
        at(s, "meta").name = name;
      });
      await saveSite(db, {
        organisationId: AGENCY_ID,
        siteId: site.id,
        ...next,
        authorId: author,
        changeSummary: name,
      });
    }
    const before = await rawRows(site.id);
    expect(before).toHaveLength(3);

    const restored = await restoreVersion(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      version: 1,
      authorId: author,
    });

    expect(restored).toMatchObject({
      version: 4,
      changeSummary: "Restored version 1",
    });
    expect(restored.spec.meta).toMatchObject({
      version: 4,
      name: originalName,
      updatedBy: author,
    });
    // The new row is the old content with only the revision fields changed.
    const old = await getVersion(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      version: 1,
    });
    const { meta: oldMeta, ...oldRest } = old.spec;
    const { meta: newMeta, ...newRest } = restored.spec;
    expect(newRest).toEqual(oldRest);
    expect({ ...newMeta, version: 0, updatedAt: "", updatedBy: "" }).toEqual({
      ...oldMeta,
      version: 0,
      updatedAt: "",
      updatedBy: "",
    });

    // Versions 1 to 3 are byte for byte what they were; one row was added.
    const after = await rawRows(site.id);
    expect(after).toHaveLength(4);
    expect(after.slice(0, 3)).toEqual(before);
    expect(after[3].spec.meta.version).toBe(4);

    // The restored version is now the current one.
    const current = await getSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(current.current.version).toBe(4);
    expect(current.current.spec.meta.name).toBe(originalName);

    // Restoring again adds another; it never reuses a number.
    const again = await restoreVersion(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      version: 2,
      authorId: author,
      changeSummary: "Back to the second",
    });
    expect(again).toMatchObject({
      version: 5,
      changeSummary: "Back to the second",
    });
    expect(again.spec.meta.name).toBe("Second");
    expect(await rawRows(site.id)).toHaveLength(5);
  });

  it("is not_found for a version that does not exist", async () => {
    const site = await newSite();
    await rejection(
      () =>
        restoreVersion(db, {
          organisationId: AGENCY_ID,
          siteId: site.id,
          version: 7,
          authorId: author,
        }),
      "not_found",
    );
    expect(await rawRows(site.id)).toHaveLength(1);
  });

  it("is unreadable, and writes nothing, for a version that cannot be opened", async () => {
    const id = await fixtures.rawSite({
      projectId: project,
      authorId: author,
      versions: [
        { version: 1, spec: { schemaVersion: 99, meta: { version: 1 } } },
      ],
    });
    await rejection(
      () =>
        restoreVersion(db, {
          organisationId: AGENCY_ID,
          siteId: id,
          version: 1,
          authorId: author,
        }),
      "unreadable",
    );
    expect(await rawRows(id)).toHaveLength(1);
  });
});

describe("another organisation's data is refused", () => {
  let foreign: string;
  beforeAll(async () => {
    // A real site in a second organisation.
    foreign = (
      await createSite(db, {
        organisationId: otherOrg,
        projectId: otherProject,
        spec: validSpec(),
        authorId: author,
      })
    ).id;
  });

  it("reads it with its own organisation", async () => {
    const site = await getSite(db, {
      organisationId: otherOrg,
      siteId: foreign,
    });
    expect(site.organisationId).toBe(otherOrg);
  });

  it("is not_found for every read when the organisation is the agency's", async () => {
    const as = { organisationId: AGENCY_ID, siteId: foreign };
    await rejection(() => getSite(db, as), "not_found");
    await rejection(() => getVersion(db, { ...as, version: 1 }), "not_found");
    await rejection(() => listVersions(db, as), "not_found");
  });

  it("is not_found for every write, and nothing is written", async () => {
    const as = { organisationId: AGENCY_ID, siteId: foreign, authorId: author };
    const spec = (
      await getSite(db, { organisationId: otherOrg, siteId: foreign })
    ).current.spec;
    await rejection(
      () => saveSite(db, { ...as, spec, baseVersion: 1 }),
      "not_found",
    );
    await rejection(
      () => restoreVersion(db, { ...as, version: 1 }),
      "not_found",
    );
    expect(await rawRows(foreign)).toHaveLength(1);
  });
});

describe("the create_site function is for service_role only", () => {
  beforeAll(setupRlsFixture);
  afterAll(teardownRlsFixture);

  const args = () => ({
    p_organisation_id: AGENCY_ID,
    p_project_id: randomUUID(),
    p_site_id: randomUUID(),
    p_spec: { schemaVersion: 1, meta: { version: 1 } },
    p_author_id: randomUUID(),
    p_change_summary: "",
  });

  it("is executable by service_role and by no other role, and not by PUBLIC", async () => {
    const signature = "public.create_site(uuid, uuid, uuid, jsonb, uuid, text)";
    const { rows } = await withPg((pg) =>
      pg.query<{ role: string; allowed: boolean }>(
        `select r as role, has_function_privilege(r, '${signature}', 'execute') as allowed
         from unnest(array['anon', 'authenticated', 'service_role']) as r`,
      ),
    );
    expect(Object.fromEntries(rows.map((r) => [r.role, r.allowed]))).toEqual({
      anon: false,
      authenticated: false,
      service_role: true,
    });

    const { rows: acl } = await withPg((pg) =>
      pg.query<{ grantee: string }>(
        `select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') as grantee
         from pg_proc p
         cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         where p.oid = '${signature}'::regprocedure and a.privilege_type = 'EXECUTE'`,
      ),
    );
    expect(acl.map((r) => r.grantee).sort()).toEqual([
      "postgres",
      "service_role",
    ]);
  });

  it("is refused over the API for the publishable key (anon)", async () => {
    const { apiUrl, publishableKey } = supabaseConfig();
    const res = await fetch(`${apiUrl}/rest/v1/rpc/create_site`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: publishableKey },
      body: JSON.stringify(args()),
    });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe("42501");
  });

  it("is refused over the API for a signed-in user, including an admin", async () => {
    for (const persona of ["admin", "client", "outsider"] as const) {
      const user = await signInAs(persona);
      const { data, error } = await user.rpc("create_site", args());
      expect(data, persona).toBeNull();
      expect(error?.code, persona).toBe("42501");
    }
  });

  it("runs with the caller's rights and a fixed search path (not security definer)", async () => {
    const { rows } = await withPg((pg) =>
      pg.query<{ prosecdef: boolean; proconfig: string[] }>(
        `select prosecdef, proconfig from pg_proc
         where oid = 'public.create_site(uuid, uuid, uuid, jsonb, uuid, text)'::regprocedure`,
      ),
    );
    expect(rows[0].prosecdef).toBe(false);
    expect(rows[0].proconfig).toContain('search_path=""');
  });
});
