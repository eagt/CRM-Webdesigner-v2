import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_SCHEMA_VERSION, migrateSpec, type SiteSpec } from "@/spec";
import {
  DEFAULT_VERSION_LIST_LIMIT,
  MAX_VERSION_LIST_LIMIT,
  createSite,
  getSite,
  getVersion,
  listVersions,
  restoreVersion,
  saveSite,
} from "@/crm/site-repository";
import { SiteRepositoryError, type SiteErrorCode } from "@/crm/sites";
import {
  argsOf,
  fakeSupabase,
  type FakeResponse,
} from "../helpers/fake-supabase";
import { at, brokenSpec, validSpec } from "../spec/helpers";

// P1.6, unit level: validation, stamping and error mapping against a scripted
// client. The real database is covered in tests/integration/site-repository.

// Wrap the real `migrateSpec` in a spy: every read must go through it.
vi.mock("@/spec", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/spec")>();
  return { ...actual, migrateSpec: vi.fn(actual.migrateSpec) };
});

const ORG = "00000000-0000-4000-8000-000000000001";
const OTHER_ORG = "00000000-0000-4000-8000-0000000000aa";
const COMPANY = "22222222-2222-4222-8222-222222222222";
const SITE = "11111111-1111-4111-8111-111111111111";
const AUTHOR = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-11-27T10:00:00.000Z");

/** The valid fixture, as a spec of `SITE` at the given revision. */
function specAt(
  version: number,
  edit?: (spec: Record<string, unknown>) => void,
) {
  return brokenSpec((spec) => {
    const meta = at(spec, "meta");
    meta.id = SITE;
    meta.version = version;
    edit?.(spec);
  });
}

const ok = (data: unknown): FakeResponse => ({ data, error: null });
const fail = (code: string, message = "boom"): FakeResponse => ({
  data: null,
  error: { code, message },
});

/** A `site_versions` row as the database returns it. */
function versionRow(version: number, spec: unknown = specAt(version)) {
  return {
    version,
    spec,
    author_id: AUTHOR,
    change_summary: `v${version}`,
    created_at: "2026-11-26T09:00:00.000Z",
  };
}

/** Run `fn`, expect it to throw a `SiteRepositoryError` with `code`, and return it. */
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

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.mocked(migrateSpec).mockClear();
});

describe("getSite", () => {
  const siteRow = (versions: unknown[]) => ({
    id: SITE,
    organisation_id: ORG,
    company_id: COMPANY,
    created_at: "2026-11-26T08:00:00.000Z",
    site_versions: versions,
  });

  it("returns the site with its current version, asked for by organisation and newest first", async () => {
    const { db, calls } = fakeSupabase({
      sites: [ok(siteRow([versionRow(3)]))],
    });
    const site = await getSite(db, { organisationId: ORG, siteId: SITE });

    expect(site).toMatchObject({
      id: SITE,
      organisationId: ORG,
      companyId: COMPANY,
      current: { version: 3, authorId: AUTHOR, changeSummary: "v3" },
    });
    expect(site.current.spec.meta.version).toBe(3);
    const [call] = calls;
    expect(
      call.ops.filter((o) => o.method === "eq").map((o) => o.args),
    ).toEqual([
      ["id", SITE],
      ["organisation_id", ORG],
    ]);
    expect(argsOf(call, "order")).toEqual([
      "version",
      { referencedTable: "site_versions", ascending: false },
    ]);
    expect(argsOf(call, "limit")).toEqual([
      1,
      { referencedTable: "site_versions" },
    ]);
  });

  it("reads the stored spec through migrateSpec and returns what it returns", async () => {
    // No older schema version exists yet (the current one is 1), so the wiring
    // is proven with a stand-in: migrateSpec gets the stored JSON, and its
    // result, not the stored JSON, is what the caller receives.
    const stored = specAt(2);
    const migrated = specAt(2, (s) => {
      at(s, "meta").name = "Migrated";
    }) as unknown as SiteSpec;
    vi.mocked(migrateSpec).mockReturnValueOnce(migrated);

    const { db } = fakeSupabase({
      sites: [ok(siteRow([versionRow(2, stored)]))],
    });
    const site = await getSite(db, { organisationId: ORG, siteId: SITE });

    expect(migrateSpec).toHaveBeenCalledWith(stored);
    expect(site.current.spec).toBe(migrated);
  });

  it("is not_found when the site does not exist in this organisation", async () => {
    const { db } = fakeSupabase({ sites: [ok(null)] });
    await rejection(
      () => getSite(db, { organisationId: OTHER_ORG, siteId: SITE }),
      "not_found",
    );
  });

  it.each([
    ["site id", "not-a-uuid", ORG],
    ["organisation id", SITE, "x"],
  ])(
    "is not_found for a malformed %s, without a query",
    async (_n, siteId, organisationId) => {
      const { db, calls } = fakeSupabase({});
      await rejection(
        () => getSite(db, { organisationId, siteId }),
        "not_found",
      );
      expect(calls).toEqual([]);
    },
  );

  it("is unreadable when the site has no versions", async () => {
    const { db } = fakeSupabase({ sites: [ok(siteRow([]))] });
    const error = await rejection(
      () => getSite(db, { organisationId: ORG, siteId: SITE }),
      "unreadable",
    );
    expect(error.message).toMatch(/no versions/);
  });

  it("is unreadable when the stored spec is newer than this code", async () => {
    const stored = specAt(1, (s) => {
      s.schemaVersion = CURRENT_SCHEMA_VERSION + 1;
    });
    const { db } = fakeSupabase({
      sites: [ok(siteRow([versionRow(1, stored)]))],
    });
    const error = await rejection(
      () => getSite(db, { organisationId: ORG, siteId: SITE }),
      "unreadable",
    );
    expect(error.migrationCode).toBe("future_version");
  });

  it("is unreadable when the stored spec does not match the schema", async () => {
    const stored = specAt(1, (s) => {
      delete s.pages;
    });
    const { db } = fakeSupabase({
      sites: [ok(siteRow([versionRow(1, stored)]))],
    });
    const error = await rejection(
      () => getSite(db, { organisationId: ORG, siteId: SITE }),
      "unreadable",
    );
    expect(error.migrationCode).toBe("invalid_spec");
    expect(error.cause).toBeDefined();
  });

  it("is query_failed when the database fails, keeping the cause", async () => {
    const { db } = fakeSupabase({
      sites: [fail("57P01", "terminating connection")],
    });
    const error = await rejection(
      () => getSite(db, { organisationId: ORG, siteId: SITE }),
      "query_failed",
    );
    expect(error.message).toMatch(/terminating connection/);
    expect(error.cause).toMatchObject({ code: "57P01" });
  });
});

describe("getVersion", () => {
  it("returns one version, filtered by site, organisation and number", async () => {
    const { db, calls } = fakeSupabase({ site_versions: [ok(versionRow(2))] });
    const version = await getVersion(db, {
      organisationId: ORG,
      siteId: SITE,
      version: 2,
    });
    expect(version.version).toBe(2);
    expect(
      calls[0].ops.filter((o) => o.method === "eq").map((o) => o.args),
    ).toEqual([
      ["site_id", SITE],
      ["organisation_id", ORG],
      ["version", 2],
    ]);
  });

  it("is not_found when there is no such version", async () => {
    const { db } = fakeSupabase({ site_versions: [ok(null)] });
    await rejection(
      () => getVersion(db, { organisationId: ORG, siteId: SITE, version: 9 }),
      "not_found",
    );
  });

  it.each([0, -1, 1.5, Number.NaN])(
    "rejects version %s as invalid, without a query",
    async (version) => {
      const { db, calls } = fakeSupabase({});
      await rejection(
        () => getVersion(db, { organisationId: ORG, siteId: SITE, version }),
        "invalid",
      );
      expect(calls).toEqual([]);
    },
  );
});

describe("listVersions", () => {
  const summary = (version: number) => ({
    version,
    author_id: AUTHOR,
    change_summary: `v${version}`,
    created_at: "2026-11-26T09:00:00.000Z",
  });

  it("asks for newest first and returns summaries without specs", async () => {
    const { db, calls } = fakeSupabase({
      sites: [
        ok({ id: SITE, site_versions: [summary(3), summary(2), summary(1)] }),
      ],
    });
    const list = await listVersions(db, { organisationId: ORG, siteId: SITE });

    expect(list.map((v) => v.version)).toEqual([3, 2, 1]);
    expect(list[0]).toEqual({
      version: 3,
      authorId: AUTHOR,
      changeSummary: "v3",
      createdAt: "2026-11-26T09:00:00.000Z",
    });
    expect(list[0]).not.toHaveProperty("spec");
    expect(argsOf(calls[0], "order")).toEqual([
      "version",
      { referencedTable: "site_versions", ascending: false },
    ]);
    expect(argsOf(calls[0], "limit")).toEqual([
      DEFAULT_VERSION_LIST_LIMIT,
      { referencedTable: "site_versions" },
    ]);
    expect(argsOf(calls[0], "select")[0]).not.toMatch(/\bspec\b/);
  });

  it("caps the limit", async () => {
    const { db, calls } = fakeSupabase({
      sites: [ok({ id: SITE, site_versions: [] })],
    });
    await listVersions(db, {
      organisationId: ORG,
      siteId: SITE,
      limit: 50_000,
    });
    expect(argsOf(calls[0], "limit")[0]).toBe(MAX_VERSION_LIST_LIMIT);
  });

  it("is not_found for a site of another organisation, not an empty list", async () => {
    const { db } = fakeSupabase({ sites: [ok(null)] });
    await rejection(
      () => listVersions(db, { organisationId: OTHER_ORG, siteId: SITE }),
      "not_found",
    );
  });
});

describe("createSite", () => {
  it("sets the site id, version, time and author on the spec, and creates it through the rpc", async () => {
    const { db, calls } = fakeSupabase({
      "rpc:create_site": [ok("2026-11-27T10:00:00.123Z")],
    });
    const site = await createSite(db, {
      organisationId: ORG,
      companyId: COMPANY,
      // Stale values the repository must replace.
      spec: brokenSpec((s) => {
        Object.assign(at(s, "meta"), { id: "someone_elses", version: 7 });
      }),
      authorId: AUTHOR,
      changeSummary: "First draft",
    });

    expect(site.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(site.current.spec.meta).toMatchObject({
      id: site.id,
      version: 1,
      updatedAt: NOW.toISOString(),
      updatedBy: AUTHOR,
    });
    expect(site).toMatchObject({
      organisationId: ORG,
      companyId: COMPANY,
      createdAt: "2026-11-27T10:00:00.123Z",
      current: { version: 1, authorId: AUTHOR, changeSummary: "First draft" },
    });

    expect(calls).toHaveLength(1);
    const [params] = argsOf(calls[0], "rpc").slice(0, 1) as [
      Record<string, unknown>,
    ];
    expect(params).toMatchObject({
      p_organisation_id: ORG,
      p_company_id: COMPANY,
      p_site_id: site.id,
      p_author_id: AUTHOR,
      p_change_summary: "First draft",
    });
    expect(params.p_spec).toEqual(site.current.spec);
  });

  it("does not call the database for an invalid spec", async () => {
    const { db, calls } = fakeSupabase({});
    const error = await rejection(
      () =>
        createSite(db, {
          organisationId: ORG,
          companyId: COMPANY,
          spec: brokenSpec((s) => {
            s.pages = [];
          }),
          authorId: AUTHOR,
        }),
      "invalid",
    );
    expect(error.issues.length).toBeGreaterThan(0);
    expect(calls).toEqual([]);
  });

  it.each([
    ["23503", "not_found"],
    ["23505", "conflict"],
    ["42501", "query_failed"],
  ] as const)("maps database error %s to %s", async (code, expected) => {
    const { db } = fakeSupabase({ "rpc:create_site": [fail(code)] });
    await rejection(
      () =>
        createSite(db, {
          organisationId: ORG,
          companyId: COMPANY,
          spec: validSpec(),
          authorId: AUTHOR,
        }),
      expected,
    );
  });

  it("says when the author is the missing row", async () => {
    const { db } = fakeSupabase({
      "rpc:create_site": [
        fail(
          "23503",
          'violates foreign key constraint "site_versions_author_id_fkey"',
        ),
      ],
    });
    const error = await rejection(
      () =>
        createSite(db, {
          organisationId: ORG,
          companyId: COMPANY,
          spec: validSpec(),
          authorId: AUTHOR,
        }),
      "not_found",
    );
    expect(error.message).toMatch(/author/);
  });

  it.each([
    ["company", { companyId: "nope", authorId: AUTHOR }],
    ["author", { companyId: COMPANY, authorId: "nope" }],
  ])("is not_found for a malformed %s id, without a query", async (_n, ids) => {
    const { db, calls } = fakeSupabase({});
    await rejection(
      () => createSite(db, { organisationId: ORG, spec: validSpec(), ...ids }),
      "not_found",
    );
    expect(calls).toEqual([]);
  });
});

describe("saveSite", () => {
  const save = (db: ReturnType<typeof fakeSupabase>["db"], over = {}) =>
    saveSite(db, {
      organisationId: ORG,
      siteId: SITE,
      baseVersion: 2,
      spec: specAt(2),
      authorId: AUTHOR,
      ...over,
    });

  const insertedRow = {
    version: 3,
    author_id: AUTHOR,
    change_summary: "",
    created_at: "2026-11-27T10:00:00.000Z",
  };

  it("inserts base + 1 and sets meta.version, updatedAt and updatedBy on the spec", async () => {
    const { db, calls, unused } = fakeSupabase({
      site_versions: [ok({ version: 2 }), ok(insertedRow)],
    });
    const saved = await save(db, {
      // Stale values the repository must replace.
      spec: specAt(2, (s) => {
        Object.assign(at(s, "meta"), {
          version: 99,
          updatedAt: "2020-01-01T00:00:00.000Z",
          updatedBy: "someone_else",
        });
      }),
      changeSummary: "Changed the hero",
    });

    expect(saved.version).toBe(3);
    expect(saved.spec.meta).toMatchObject({
      version: 3,
      updatedAt: NOW.toISOString(),
      updatedBy: AUTHOR,
    });

    const [, insert] = calls;
    const [row] = argsOf(insert, "insert") as [Record<string, unknown>];
    expect(row).toMatchObject({
      organisation_id: ORG,
      site_id: SITE,
      version: 3,
      author_id: AUTHOR,
      change_summary: "Changed the hero",
    });
    expect(row.spec).toEqual(saved.spec);
    expect(unused()).toEqual([]);
  });

  it("is a conflict, with nothing inserted, when the site has moved on since the base", async () => {
    const { db, calls } = fakeSupabase({ site_versions: [ok({ version: 4 })] });
    const error = await rejection(() => save(db), "conflict");
    expect(error).toMatchObject({ baseVersion: 2, currentVersion: 4 });
    expect(calls.flatMap((c) => c.ops.map((o) => o.method))).not.toContain(
      "insert",
    );
  });

  it("is a conflict when the base is ahead of the site, so no version number is skipped", async () => {
    const { db, calls } = fakeSupabase({ site_versions: [ok({ version: 1 })] });
    await rejection(() => save(db), "conflict");
    expect(calls.flatMap((c) => c.ops.map((o) => o.method))).not.toContain(
      "insert",
    );
  });

  it("is a conflict when another save takes the same number first (unique violation)", async () => {
    const { db } = fakeSupabase({
      site_versions: [ok({ version: 2 }), fail("23505", "duplicate key")],
    });
    const error = await rejection(() => save(db), "conflict");
    expect(error.baseVersion).toBe(2);
    expect(error.cause).toMatchObject({ code: "23505" });
  });

  it("is not_found when the site has no versions or is not in this organisation", async () => {
    const { db } = fakeSupabase({ site_versions: [ok(null)] });
    await rejection(() => save(db), "not_found");
  });

  it.each([
    ["23503", "not_found"],
    ["23514", "invalid"],
    ["42501", "query_failed"],
  ] as const)("maps an insert error %s to %s", async (code, expected) => {
    const { db } = fakeSupabase({
      site_versions: [ok({ version: 2 }), fail(code)],
    });
    await rejection(() => save(db), expected);
  });

  describe("validates before it reads or writes anything", () => {
    it.each([
      [
        "a spec that breaks a schema rule",
        specAt(2, (s) => {
          s.pages = [];
        }),
      ],
      ["an unknown key", specAt(2, (s) => (s.extra = true))],
      [
        "a spec without schemaVersion",
        specAt(2, (s) => {
          delete s.schemaVersion;
        }),
      ],
      ["a spec without meta", specAt(2, (s) => delete s.meta)],
      ["null", null],
      ["an array", []],
    ])("rejects %s as invalid", async (_n, spec) => {
      const { db, calls } = fakeSupabase({});
      const error = await rejection(() => save(db, { spec }), "invalid");
      expect(error.issues.length).toBeGreaterThan(0);
      expect(calls).toEqual([]);
    });

    it("rejects a spec that belongs to another site (meta.id)", async () => {
      const { db, calls } = fakeSupabase({});
      const spec = specAt(2, (s) => {
        at(s, "meta").id = "another_site";
      });
      const error = await rejection(() => save(db, { spec }), "invalid");
      expect(error.message).toMatch(/another_site/);
      expect(calls).toEqual([]);
    });

    it("reports where the schema failed", async () => {
      const { db } = fakeSupabase({});
      const spec = specAt(2, (s) => {
        at(s, "meta").language = "not a tag";
      });
      const error = await rejection(() => save(db, { spec }), "invalid");
      expect(error.message).toMatch(/meta\.language/);
      expect(error.issues[0].path).toEqual(["meta", "language"]);
    });

    it.each([0, -3, 1.5, Number.NaN])(
      "rejects base version %s",
      async (baseVersion) => {
        const { db, calls } = fakeSupabase({});
        await rejection(() => save(db, { baseVersion }), "invalid");
        expect(calls).toEqual([]);
      },
    );

    it("rejects a change summary over 500 characters", async () => {
      const { db, calls } = fakeSupabase({});
      await rejection(
        () => save(db, { changeSummary: "x".repeat(501) }),
        "invalid",
      );
      expect(calls).toEqual([]);
    });

    it("is not_found for malformed ids", async () => {
      const { db, calls } = fakeSupabase({});
      await rejection(() => save(db, { siteId: "nope" }), "not_found");
      await rejection(() => save(db, { authorId: "nope" }), "not_found");
      expect(calls).toEqual([]);
    });
  });
});

describe("restoreVersion", () => {
  const oldSpec = specAt(1, (s) => {
    at(s, "meta").name = "The first name";
    at(s, "meta").updatedBy = "first_author";
    at(s, "meta").updatedAt = "2026-11-20T00:00:00.000Z";
  });

  const restore = (db: ReturnType<typeof fakeSupabase>["db"], over = {}) =>
    restoreVersion(db, {
      organisationId: ORG,
      siteId: SITE,
      version: 1,
      authorId: AUTHOR,
      ...over,
    });

  const insertedRow = (version: number, summary: string) => ({
    version,
    author_id: AUTHOR,
    change_summary: summary,
    created_at: "2026-11-27T10:00:00.000Z",
  });

  it("saves a copy of the old version as current + 1 and rewrites meta.version, updatedAt and updatedBy", async () => {
    const { db, calls } = fakeSupabase({
      site_versions: [
        ok(versionRow(1, oldSpec)),
        ok({ version: 4 }),
        ok(versionRow(4, oldSpec)),
        ok(insertedRow(5, "Restored version 1")),
      ],
    });
    const restored = await restore(db);

    expect(restored.version).toBe(5);
    expect(restored.changeSummary).toBe("Restored version 1");
    // Rewritten for the new row ...
    expect(restored.spec.meta).toMatchObject({
      version: 5,
      updatedAt: NOW.toISOString(),
      updatedBy: AUTHOR,
    });
    // ... and everything else as it was.
    expect(restored.spec.meta.name).toBe("The first name");
    expect(restored.spec.meta.id).toBe(SITE);
    expect(restored.spec.pages).toEqual((oldSpec.pages as unknown) ?? []);

    const [row] = argsOf(calls[3], "insert") as [Record<string, unknown>];
    expect(row).toMatchObject({
      version: 5,
      site_id: SITE,
      organisation_id: ORG,
    });
    expect(row.spec).toEqual(restored.spec);
    // Only one write, and it is an insert: history is never touched.
    const methods = calls.flatMap((c) => c.ops.map((o) => o.method));
    expect(
      methods.filter((m) => ["update", "delete", "upsert"].includes(m)),
    ).toEqual([]);
    expect(methods.filter((m) => m === "insert")).toHaveLength(1);
  });

  it("keeps the status the site has now: a restore never publishes or unpublishes (P11.7)", async () => {
    const live = specAt(4, (s) => {
      at(s, "meta").status = "published";
    });
    const { db } = fakeSupabase({
      site_versions: [
        ok(versionRow(1, oldSpec)),
        ok({ version: 4 }),
        ok(versionRow(4, live)),
        ok(insertedRow(5, "Restored version 1")),
      ],
    });
    const restored = await restore(db);
    expect(restored.spec.meta.status).toBe("published");
    expect(restored.spec.meta.name).toBe("The first name");
  });

  it("does not change the old spec object it was handed", async () => {
    const stored = structuredClone(oldSpec);
    const { db } = fakeSupabase({
      site_versions: [
        ok(versionRow(1, stored)),
        ok({ version: 2 }),
        ok(versionRow(2, oldSpec)),
        ok(insertedRow(3, "Restored version 1")),
      ],
    });
    await restore(db);
    expect(stored).toEqual(oldSpec);
  });

  it("uses the summary it is given", async () => {
    const { db, calls } = fakeSupabase({
      site_versions: [
        ok(versionRow(1, oldSpec)),
        ok({ version: 1 }),
        ok(versionRow(1, oldSpec)),
        ok(insertedRow(2, "Back to the launch copy")),
      ],
    });
    await restore(db, { changeSummary: "Back to the launch copy" });
    const [row] = argsOf(calls[3], "insert") as [Record<string, unknown>];
    expect(row.change_summary).toBe("Back to the launch copy");
  });

  it("is not_found for a version that does not exist", async () => {
    const { db } = fakeSupabase({ site_versions: [ok(null)] });
    await rejection(() => restore(db, { version: 9 }), "not_found");
  });

  it("is unreadable, and writes nothing, when the old version cannot be opened", async () => {
    const tooNew = specAt(1, (s) => {
      s.schemaVersion = 7;
    });
    const { db, calls } = fakeSupabase({
      site_versions: [ok(versionRow(1, tooNew))],
    });
    const error = await rejection(() => restore(db), "unreadable");
    expect(error.migrationCode).toBe("future_version");
    expect(calls.flatMap((c) => c.ops.map((o) => o.method))).not.toContain(
      "insert",
    );
  });

  it("is a conflict when another save takes the number first", async () => {
    const { db } = fakeSupabase({
      site_versions: [
        ok(versionRow(1, oldSpec)),
        ok({ version: 4 }),
        ok(versionRow(4, oldSpec)),
        fail("23505"),
      ],
    });
    await rejection(() => restore(db), "conflict");
  });

  it("is invalid, and writes nothing, when the old spec is for another site (meta.id)", async () => {
    const foreign = specAt(1, (s) => {
      at(s, "meta").id = "another_site";
    });
    const { db, calls } = fakeSupabase({
      site_versions: [
        ok(versionRow(1, foreign)),
        ok({ version: 1 }),
        ok(versionRow(1, oldSpec)),
      ],
    });
    await rejection(() => restore(db), "invalid");
    expect(calls.flatMap((c) => c.ops.map((o) => o.method))).not.toContain(
      "insert",
    );
  });
});
