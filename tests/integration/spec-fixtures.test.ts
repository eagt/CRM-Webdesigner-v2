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
import {
  CURRENT_SCHEMA_VERSION,
  diffSpecs,
  isSpecDiffEmpty,
  migrateSpec,
  type SiteSpec,
} from "@/spec";
import { AGENCY_ID, SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, withPg } from "../helpers/supabase";
import {
  invalidCases,
  invalidFixture,
  oldVersionFixture,
  oldVersionFixtureNames,
  validFixture,
  validFixtureNames,
} from "../spec/fixtures";
import { at } from "../spec/helpers";

// P1.8: the fixture set through the real repository and database, which is the
// Phase 1 "Done when" check: a spec can be saved, versioned, diffed and
// restored, and an invalid spec is rejected at every boundary.
//
// These tests go through the API, so their writes are committed;
// `SiteFixtures` removes them in `afterAll` (see its comment).

const fixtures = new SiteFixtures();
const db = serviceDb();

let company: string;
let author: string;

beforeAll(async () => {
  company = await fixtures.company();
  author = await fixtures.author();
});
afterAll(() => fixtures.cleanup());

const sorted = (values: readonly string[]) => [...values].sort();
const pathsOf = (error: SiteRepositoryError) =>
  sorted(error.issues.map((issue) => issue.path.join(".")));

/** The `SiteRepositoryError` that `fn` rejects with, which must have `code`. */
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

async function versionNumbers(siteId: string): Promise<number[]> {
  const { rows } = await withPg((pg) =>
    pg.query(
      "select version from public.site_versions where site_id = $1 order by version",
      [siteId],
    ),
  );
  return rows.map((row) => row.version as number);
}

async function siteCount(): Promise<number> {
  const { rows } = await withPg((pg) =>
    pg.query(
      "select count(*)::int as n from public.sites where company_id = $1",
      [company],
    ),
  );
  return rows[0].n as number;
}

const ids = { organisationId: AGENCY_ID };

// ---------------------------------------------------------------------------
// Valid fixtures: save, version, diff, restore
// ---------------------------------------------------------------------------

describe.each(validFixtureNames())("%s through the repository", (name) => {
  it("is saved, versioned twice, read back, diffed, restored, and listed newest first", async () => {
    // --- create: version 1, stamped by the repository ---------------------
    const original = migrateSpec(validFixture(name));
    const created = await createSite(db, {
      ...ids,
      companyId: company,
      spec: validFixture(name),
      authorId: author,
      changeSummary: "First draft",
    });
    const siteId = created.id;
    expect(created.current.version).toBe(1);
    expect(created.current.spec.meta).toMatchObject({
      id: siteId,
      version: 1,
      updatedBy: author,
    });
    // Only the fields the repository owns differ from the fixture.
    const pristine = diffSpecs(original, created.current.spec);
    expect(pristine.meta.map((change) => change.path)).toEqual([["id"]]);
    expect(pristine.pages.changed).toEqual([]);

    // --- read back: the whole spec survives jsonb storage -------------------
    const v1 = await getVersion(db, { ...ids, siteId, version: 1 });
    expect(v1.spec).toEqual(created.current.spec);
    expect(v1.changeSummary).toBe("First draft");
    expect(v1.authorId).toBe(author);

    // --- save twice (version 2, then 3) -----------------------------------
    const second = structuredClone(v1.spec) as SiteSpec;
    second.meta.name = `${v1.spec.meta.name} (edited)`;
    second.redirects.push({ from: "/added-by-test", to: "/" });
    const saved2 = await saveSite(db, {
      ...ids,
      siteId,
      baseVersion: 1,
      spec: second,
      authorId: author,
      changeSummary: "Rename and add a redirect",
    });
    expect(saved2.version).toBe(2);
    expect(saved2.spec.meta.version).toBe(2);

    const third = structuredClone(saved2.spec) as SiteSpec;
    third.pages[0]!.title = "Edited twice";
    third.redirects = third.redirects.filter(
      (redirect) => redirect.from !== "/added-by-test",
    );
    const saved3 = await saveSite(db, {
      ...ids,
      siteId,
      baseVersion: 2,
      spec: third,
      authorId: author,
      changeSummary: "New page title, redirect removed again",
    });
    expect(saved3.version).toBe(3);
    expect(saved3.spec.meta.version).toBe(3);

    // --- getVersion twice, then diff the two -------------------------------
    const read2 = await getVersion(db, { ...ids, siteId, version: 2 });
    const read3 = await getVersion(db, { ...ids, siteId, version: 3 });
    expect(read2.spec).toEqual(saved2.spec);
    expect(read3.spec).toEqual(saved3.spec);

    const first = diffSpecs(v1.spec, read2.spec);
    expect(first.meta.map((c) => c.path)).toEqual([["name"]]);
    expect(first.redirects.added.map((r) => r.value)).toEqual([
      { from: "/added-by-test", to: "/" },
    ]);
    expect(first.pages.changed).toEqual([]);
    expect(first.sections.changed).toEqual([]);

    const next = diffSpecs(read2.spec, read3.spec);
    expect(next.meta).toEqual([]);
    expect(next.pages.changed).toMatchObject([
      {
        id: read3.spec.pages[0]!.id,
        changes: [
          {
            kind: "changed",
            path: ["title"],
            after: "Edited twice",
          },
        ],
      },
    ]);
    expect(next.redirects.removed.map((r) => r.value)).toEqual([
      { from: "/added-by-test", to: "/" },
    ]);

    // --- history is newest first, and carries who and why ------------------
    const history = await listVersions(db, { ...ids, siteId });
    expect(history.map((v) => v.version)).toEqual([3, 2, 1]);
    expect(history.map((v) => v.changeSummary)).toEqual([
      "New page title, redirect removed again",
      "Rename and add a redirect",
      "First draft",
    ]);
    expect(history.every((v) => v.authorId === author)).toBe(true);

    // --- restore version 1: a new version 4, history untouched -------------
    const restored = await restoreVersion(db, {
      ...ids,
      siteId,
      version: 1,
      authorId: author,
    });
    expect(restored.version).toBe(4);
    expect(restored.changeSummary).toBe("Restored version 1");
    expect(restored.spec.meta.version).toBe(4);
    // Same content as version 1, only the revision fields differ. A stored
    // `published` status (written before P11.1) is restored as `draft`.
    const expected = structuredClone(v1.spec) as SiteSpec;
    if (expected.meta.status === "published") expected.meta.status = "draft";
    expect(isSpecDiffEmpty(diffSpecs(expected, restored.spec))).toBe(true);
    expect(isSpecDiffEmpty(diffSpecs(read3.spec, restored.spec))).toBe(false);

    const afterRestore = await listVersions(db, { ...ids, siteId });
    expect(afterRestore.map((v) => v.version)).toEqual([4, 3, 2, 1]);
    expect(await versionNumbers(siteId)).toEqual([1, 2, 3, 4]);

    // Versions 1 to 3 are exactly as they were.
    expect((await getVersion(db, { ...ids, siteId, version: 1 })).spec).toEqual(
      v1.spec,
    );
    expect((await getVersion(db, { ...ids, siteId, version: 2 })).spec).toEqual(
      read2.spec,
    );
    expect((await getVersion(db, { ...ids, siteId, version: 3 })).spec).toEqual(
      read3.spec,
    );

    const current = await getSite(db, { ...ids, siteId });
    expect(current.current.version).toBe(4);
    expect(current.current.spec).toEqual(restored.spec);
  });

  it("refuses a save from a stale version and writes nothing", async () => {
    const created = await createSite(db, {
      ...ids,
      companyId: company,
      spec: validFixture(name),
      authorId: author,
    });
    await saveSite(db, {
      ...ids,
      siteId: created.id,
      baseVersion: 1,
      spec: created.current.spec,
      authorId: author,
    });
    const error = await rejection(
      () =>
        saveSite(db, {
          ...ids,
          siteId: created.id,
          baseVersion: 1,
          spec: created.current.spec,
          authorId: author,
        }),
      "conflict",
    );
    expect(error.currentVersion).toBe(2);
    expect(await versionNumbers(created.id)).toEqual([1, 2]);
  });
});

// ---------------------------------------------------------------------------
// Invalid fixtures: rejected on write, on read and by the database
// ---------------------------------------------------------------------------

describe.each(Object.entries(invalidCases))("invalid: %s", (name, expected) => {
  it("is rejected by createSite as invalid, with the issue paths, and no site is left behind", async () => {
    const before = await siteCount();
    const error = await rejection(
      () =>
        createSite(db, {
          ...ids,
          companyId: company,
          spec: invalidFixture(name),
          authorId: author,
        }),
      "invalid",
    );
    expect(pathsOf(error)).toEqual(sorted(expected.paths));
    expect(await siteCount()).toBe(before);
  });

  it("is rejected by saveSite as invalid, with the issue paths, and no version is written", async () => {
    const site = await createSite(db, {
      ...ids,
      companyId: company,
      spec: validFixture("valid-small"),
      authorId: author,
    });
    // The site's own id, so the rejection is the rule under test and not a
    // spec saved into the wrong site.
    const spec = invalidFixture(name);
    at(spec, "meta").id = site.id;
    const error = await rejection(
      () =>
        saveSite(db, {
          ...ids,
          siteId: site.id,
          baseVersion: 1,
          spec,
          authorId: author,
        }),
      "invalid",
    );
    expect(pathsOf(error)).toEqual(sorted(expected.paths));
    expect(await versionNumbers(site.id)).toEqual([1]);
  });

  if (expected.migration === "missing_version") {
    it("cannot even be stored: the database requires a numeric schemaVersion", async () => {
      await expect(
        fixtures.rawSite({
          companyId: company,
          authorId: author,
          versions: [{ version: 1, spec: invalidFixture(name) }],
        }),
      ).rejects.toMatchObject({
        code: "23514",
        constraint: "site_versions_spec_shape",
      });
    });
  } else {
    it(`is unreadable (${expected.migration}) when it is found in storage, not a crash`, async () => {
      const siteId = await fixtures.rawSite({
        companyId: company,
        authorId: author,
        versions: [{ version: 1, spec: invalidFixture(name) }],
      });
      const error = await rejection(
        () => getSite(db, { ...ids, siteId }),
        "unreadable",
      );
      expect(error.migrationCode).toBe(expected.migration);
      // The rest of the history stays usable.
      const history = await listVersions(db, { ...ids, siteId });
      expect(history.map((v) => v.version)).toEqual([1]);
    });
  }
});

// ---------------------------------------------------------------------------
// Old schema versions: a spec stored by an older release reads back migrated
// ---------------------------------------------------------------------------

describe.each(oldVersionFixtureNames())(
  "old version %s, found in storage",
  (name) => {
    it("reads back migrated to the current schema, while the stored row stays as it was written", async () => {
      const stored = oldVersionFixture(name);
      expect(stored.schemaVersion).toBeLessThan(CURRENT_SCHEMA_VERSION);
      const siteId = await fixtures.rawSite({
        companyId: company,
        authorId: author,
        versions: [{ version: 1, spec: stored }],
      });

      // getSite and getVersion both go through migrateSpec.
      const expected = migrateSpec(stored);
      const read = await getVersion(db, { ...ids, siteId, version: 1 });
      expect(read.spec).toEqual(expected);
      expect(read.spec.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect((await getSite(db, { ...ids, siteId })).current.spec).toEqual(
        expected,
      );

      // Nothing was rewritten: the row still holds the old shape.
      const { rows } = await withPg((pg) =>
        pg.query(
          "select spec from public.site_versions where site_id = $1 and version = 1",
          [siteId],
        ),
      );
      expect(rows[0].spec).toEqual(stored);
    });

    it("can be saved on top of: version 2 is written in the current schema, version 1 is untouched", async () => {
      const stored = oldVersionFixture(name);
      const siteId = await fixtures.rawSite({
        companyId: company,
        authorId: author,
        versions: [{ version: 1, spec: stored }],
      });
      const loaded = await getVersion(db, { ...ids, siteId, version: 1 });
      const edited = structuredClone(loaded.spec) as SiteSpec;
      // The migrated spec carries the stored meta.id, so point it at this site.
      edited.meta.id = siteId;
      edited.meta.name = `${edited.meta.name} (edited)`;

      const saved = await saveSite(db, {
        ...ids,
        siteId,
        baseVersion: 1,
        spec: edited,
        authorId: author,
        changeSummary: "Edit on top of a migrated version",
      });
      expect(saved.version).toBe(2);
      expect(saved.spec.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);

      const { rows } = await withPg((pg) =>
        pg.query(
          "select version, spec->'schemaVersion' as schema_version from public.site_versions where site_id = $1 order by version",
          [siteId],
        ),
      );
      expect(rows.map((r) => [r.version, r.schema_version])).toEqual([
        [1, stored.schemaVersion],
        [2, CURRENT_SCHEMA_VERSION],
      ]);
    });
  },
);
