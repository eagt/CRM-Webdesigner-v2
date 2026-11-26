import { describe, expect, it } from "vitest";
import { createSite, getVersion, saveSite } from "@/crm/site-repository";
import { SiteRepositoryError, stampRevision } from "@/crm/sites";
import {
  CURRENT_SCHEMA_VERSION,
  diffSpecs,
  isSpecDiffEmpty,
  migrateSpec,
  sectionTypes,
  sectionVariants,
  siteSpecSchema,
  SpecMigrationError,
  type SiteSpec,
} from "@/spec";
import { fakeSupabase } from "../helpers/fake-supabase";
import { at, deepFreeze, reverseKeys, type Json } from "./helpers";
import {
  invalidCases,
  invalidFixture,
  invalidFixtureNames,
  oldVersionFixture,
  oldVersionFixtureNames,
  validFixture,
  validFixtureNames,
} from "./fixtures";

// P1.8: the fixture set (tests/fixtures/spec) against every boundary of Phase 1:
// the schema, `migrateSpec`, the repository (write and read), the diff and the
// revision stamp. The database side is in tests/integration/spec-fixtures.test.ts.

const ORG = "00000000-0000-4000-8000-000000000001";
const PROJECT = "22222222-2222-4222-8222-222222222222";
const SITE = "11111111-1111-4111-8111-111111111111";
const AUTHOR = "33333333-3333-4333-8333-333333333333";

const sorted = (values: readonly string[]) => [...values].sort();

function schemaPaths(input: unknown): string[] {
  const result = siteSpecSchema.safeParse(input);
  return result.success
    ? []
    : sorted(result.error.issues.map((issue) => issue.path.join(".")));
}

/** The error `migrateSpec` throws for `input`. */
function migrationError(input: unknown): SpecMigrationError {
  try {
    migrateSpec(input);
  } catch (error) {
    expect(error).toBeInstanceOf(SpecMigrationError);
    return error as SpecMigrationError;
  }
  throw new Error("Expected migrateSpec to throw, but it succeeded");
}

// ---------------------------------------------------------------------------
// The set itself
// ---------------------------------------------------------------------------

describe("the fixture set", () => {
  it("has 2 to 3 valid fixtures", () => {
    expect(validFixtureNames()).toEqual([
      "valid-restaurant",
      "valid-small",
      "valid-studio",
    ]);
  });

  it("has an expectation for every invalid fixture, and a fixture for every expectation", () => {
    expect(invalidFixtureNames()).toEqual(sorted(Object.keys(invalidCases)));
  });

  const valid = validFixtureNames().map((name) => validFixture(name));
  const sections = valid.flatMap((spec) =>
    (spec.pages as Json[]).flatMap((page) => page.sections as Json[]),
  );
  const media = valid.flatMap((spec) => spec.mediaLibrary as Json[]);

  it("covers every section type and every variant of each", () => {
    const used = new Set(sections.map((s) => `${s.type}:${s.variant}`));
    const all = sectionTypes.flatMap((type) =>
      sectionVariants[type].map((variant) => `${type}:${variant}`),
    );
    expect(sorted([...used])).toEqual(sorted(all));
  });

  it("covers hidden and anchored sections, and page-level seo", () => {
    expect(sections.some((s) => s.visible === false)).toBe(true);
    expect(sections.some((s) => typeof s.anchorId === "string")).toBe(true);
    const pages = valid.flatMap((spec) => spec.pages as Json[]);
    expect(pages.some((p) => p.seo !== undefined)).toBe(true);
    expect(pages.some((p) => String(p.slug).includes("/"))).toBe(true);
  });

  it("covers image and video media, and all four video sources", () => {
    expect(new Set(media.map((m) => m.kind))).toEqual(
      new Set(["image", "video"]),
    );
    const sources = media
      .filter((m) => m.kind === "video")
      .map((m) => at(m, "source").type);
    expect(new Set(sources)).toEqual(
      new Set(["upload", "url", "youtube", "vimeo"]),
    );
    // Optional video parts: poster, captions, dimensions, licence note.
    const videos = media.filter((m) => m.kind === "video");
    for (const key of ["poster", "captions", "width", "licenceNote"]) {
      expect(videos.some((v) => v[key] !== undefined)).toBe(true);
    }
  });

  it("covers galleries (also one mixing images and a video), a blog with drafts and published posts, navigation, forms and redirects", () => {
    const galleries = valid.flatMap((s) => s.galleries as Json[]);
    expect(galleries.some((g) => (g.items as Json[]).length > 0)).toBe(true);
    const kindOf = (id: unknown) => media.find((m) => m.id === id)?.kind;
    expect(
      galleries.some(
        (g) =>
          new Set((g.items as Json[]).map((i) => kindOf(i.mediaId))).size === 2,
      ),
    ).toBe(true);

    const posts = valid.flatMap((s) => at(s, "blog").posts as Json[]);
    expect(new Set(posts.map((p) => p.status))).toEqual(
      new Set(["draft", "published"]),
    );
    expect(posts.some((p) => p.cover !== undefined)).toBe(true);

    for (const area of ["header", "footer"]) {
      const links = valid.flatMap((s) => at(s, "navigation")[area] as Json[]);
      expect(new Set(links.map((l) => at(l, "target").kind))).toEqual(
        new Set(["page", "external"]),
      );
    }

    const forms = valid.flatMap((s) => s.forms as Json[]);
    expect(forms.length).toBeGreaterThanOrEqual(4);
    const fieldTypes = forms.flatMap((f) =>
      (f.fields as Json[]).map((x) => x.type),
    );
    expect(new Set(fieldTypes)).toEqual(
      new Set(["text", "email", "tel", "textarea", "select", "checkbox"]),
    );

    const redirects = valid.flatMap((s) => s.redirects as Json[]);
    expect(redirects.some((r) => String(r.to).startsWith("/"))).toBe(true);
    expect(redirects.some((r) => String(r.to).startsWith("https://"))).toBe(
      true,
    );
  });

  it("covers both source origins, a custom domain, every site status and different design tokens", () => {
    expect(new Set(valid.map((s) => at(s, "source").origin))).toEqual(
      new Set(["url", "questionnaire"]),
    );
    expect(valid.some((s) => at(s, "meta").domain !== undefined)).toBe(true);
    expect(valid.some((s) => at(s, "design").designMd !== undefined)).toBe(
      true,
    );
    expect(new Set(valid.map((s) => at(s, "meta").status)).size).toBe(3);

    const distinct = (pick: (spec: Json) => unknown) =>
      new Set(valid.map((spec) => JSON.stringify(pick(spec)))).size;
    const tokens = (spec: Json) => at(spec, "design", "tokens");
    expect(distinct((s) => at(s, "design").template)).toBe(valid.length);
    expect(distinct((s) => at(tokens(s), "colors").primary)).toBe(valid.length);
    expect(distinct((s) => tokens(s).fonts)).toBe(valid.length);
    expect(distinct((s) => tokens(s).typeScale)).toBe(valid.length);
    expect(distinct((s) => tokens(s).radius)).toBe(valid.length);
    expect(distinct((s) => tokens(s).shadows)).toBe(valid.length);
    expect(distinct((s) => tokens(s).buttonStyle)).toBe(valid.length);
    expect(new Set(valid.map((s) => tokens(s).motion))).toEqual(
      new Set(["none", "subtle"]),
    );
    const fontSources = valid.flatMap((s) => {
      const fonts = at(tokens(s), "fonts");
      return [at(fonts, "heading").source, at(fonts, "body").source];
    });
    expect(new Set(fontSources)).toEqual(new Set(["google", "upload"]));
  });

  it("gives every fixture its own site id", () => {
    expect(new Set(valid.map((s) => at(s, "meta").id)).size).toBe(valid.length);
  });
});

// ---------------------------------------------------------------------------
// Valid fixtures
// ---------------------------------------------------------------------------

describe.each(validFixtureNames())("%s", (name) => {
  it("passes siteSpecSchema and has the current schemaVersion", () => {
    const spec = validFixture(name);
    const result = siteSpecSchema.safeParse(spec);
    expect(result.error?.issues).toBeUndefined();
    expect(spec.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it("passes migrateSpec and comes back unchanged (no defaults, nothing dropped)", () => {
    const spec = validFixture(name);
    expect(migrateSpec(spec)).toEqual(spec);
    expect(migrateSpec(spec)).toEqual(siteSpecSchema.parse(spec));
  });

  it("does not change its input when read or diffed", () => {
    const spec = deepFreeze(validFixture(name));
    expect(() => migrateSpec(spec)).not.toThrow();
    expect(() => diffSpecs(spec as never, spec as never)).not.toThrow();
  });

  it("survives a JSON round trip, also with every key order reversed (jsonb reorders keys)", () => {
    const spec = migrateSpec(validFixture(name));
    const round = JSON.parse(JSON.stringify(spec)) as unknown;
    expect(round).toEqual(spec);
    expect(migrateSpec(round)).toEqual(spec);

    const reordered = migrateSpec(reverseKeys(round));
    expect(reordered).toEqual(spec);
    expect(isSpecDiffEmpty(diffSpecs(spec, reordered))).toBe(true);
  });

  it("diffs as empty against itself and against a copy", () => {
    const spec = migrateSpec(validFixture(name));
    expect(isSpecDiffEmpty(diffSpecs(spec, spec))).toBe(true);
    expect(isSpecDiffEmpty(diffSpecs(spec, structuredClone(spec)))).toBe(true);
  });

  it("diffs as empty against a repository-style restamp, which really changes the revision fields", () => {
    const spec = migrateSpec(validFixture(name));
    const restamped = siteSpecSchema.parse(
      stampRevision(spec, {
        version: spec.meta.version + 4,
        authorId: AUTHOR,
        now: new Date("2027-01-02T03:04:05.000Z"),
      }),
    );
    expect(restamped.meta.version).not.toBe(spec.meta.version);
    expect(restamped.meta.updatedAt).not.toBe(spec.meta.updatedAt);
    expect(restamped.meta.updatedBy).not.toBe(spec.meta.updatedBy);
    expect(isSpecDiffEmpty(diffSpecs(spec, restamped))).toBe(true);
  });

  it("shows exactly one edit as one change", () => {
    const before = migrateSpec(validFixture(name));
    const edited = structuredClone(before);
    edited.pages[0]!.title = "A new title";
    edited.meta.name = `${before.meta.name} (renamed)`;
    const diff = diffSpecs(before, edited);
    expect(diff.meta.map((c) => c.path)).toEqual([["name"]]);
    expect(diff.pages.changed).toEqual([
      {
        id: before.pages[0]!.id,
        changes: [
          {
            kind: "changed",
            path: ["title"],
            before: before.pages[0]!.title,
            after: "A new title",
          },
        ],
      },
    ]);
    expect(diff.sections.changed).toEqual([]);
  });

  it("fits the database size cap (2 MiB of JSON)", () => {
    expect(Buffer.byteLength(JSON.stringify(validFixture(name)))).toBeLessThan(
      2 * 1024 * 1024,
    );
  });
});

it("diffs two different fixtures as different", () => {
  const [a, b, c] = validFixtureNames().map(
    (name) => migrateSpec(validFixture(name)) as SiteSpec,
  );
  for (const [x, y] of [
    [a!, b!],
    [b!, c!],
    [a!, c!],
  ] as const) {
    expect(isSpecDiffEmpty(diffSpecs(x, y))).toBe(false);
  }
});

// ---------------------------------------------------------------------------
// Old schema versions
// ---------------------------------------------------------------------------

describe("old-version fixtures", () => {
  it("has one for every version below the current one, so each migration step is exercised", () => {
    const have = new Set(
      oldVersionFixtureNames().map((name) =>
        Number(/^v(\d+)-/.exec(name)?.[1]),
      ),
    );
    for (let from = 1; from < CURRENT_SCHEMA_VERSION; from++) {
      expect(have.has(from), `no old-versions/v${from}-*.json fixture`).toBe(
        true,
      );
    }
  });

  it.each(oldVersionFixtureNames())(
    "%s migrates to the current schema",
    (name) => {
      const old = oldVersionFixture(name);
      expect(old.schemaVersion).toBeLessThan(CURRENT_SCHEMA_VERSION);
      expect(migrateSpec(old).schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    },
  );
});

// ---------------------------------------------------------------------------
// Invalid fixtures, at every boundary
// ---------------------------------------------------------------------------

describe.each(Object.entries(invalidCases))("invalid: %s", (name, expected) => {
  it(`is rejected by siteSpecSchema at ${expected.paths.join(", ")} (${expected.why})`, () => {
    const result = siteSpecSchema.safeParse(invalidFixture(name));
    expect(result.success).toBe(false);
    expect(schemaPaths(invalidFixture(name))).toEqual(sorted(expected.paths));
  });

  it(`is rejected by migrateSpec with ${expected.migration}`, () => {
    const error = migrationError(invalidFixture(name));
    expect(error.code).toBe(expected.migration);
    if (expected.migration === "invalid_spec") {
      expect(sorted(error.issues.map((issue) => issue.path.join(".")))).toEqual(
        sorted(expected.paths),
      );
    }
  });

  it("is rejected by createSite as invalid, with the same issue paths, before any query", async () => {
    const { db, calls } = fakeSupabase({});
    const error = await createSite(db, {
      organisationId: ORG,
      projectId: PROJECT,
      spec: invalidFixture(name),
      authorId: AUTHOR,
    }).then(
      () => {
        throw new Error("Expected createSite to be rejected");
      },
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(SiteRepositoryError);
    expect((error as SiteRepositoryError).code).toBe("invalid");
    expect(
      sorted(
        (error as SiteRepositoryError).issues.map((i) => i.path.join(".")),
      ),
    ).toEqual(sorted(expected.paths));
    expect(calls).toHaveLength(0);
  });

  it("is rejected by saveSite as invalid, with the same issue paths, before any query", async () => {
    // meta.id is set to the site's own, so the rejection is about the rule
    // under test and not about saving into the wrong site.
    const spec = invalidFixture(name);
    at(spec, "meta").id = SITE;
    const { db, calls } = fakeSupabase({});
    const error = await saveSite(db, {
      organisationId: ORG,
      siteId: SITE,
      baseVersion: 1,
      spec,
      authorId: AUTHOR,
    }).then(
      () => {
        throw new Error("Expected saveSite to be rejected");
      },
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(SiteRepositoryError);
    expect((error as SiteRepositoryError).code).toBe("invalid");
    expect(
      sorted(
        (error as SiteRepositoryError).issues.map((i) => i.path.join(".")),
      ),
    ).toEqual(sorted(expected.paths));
    expect(calls).toHaveLength(0);
  });

  it(`is unreadable (${expected.migration}) when it is found in storage`, async () => {
    const { db } = fakeSupabase({
      site_versions: [
        {
          data: {
            version: 1,
            spec: invalidFixture(name),
            author_id: AUTHOR,
            change_summary: "",
            created_at: "2026-11-26T09:00:00.000Z",
          },
          error: null,
        },
      ],
    });
    const error = await getVersion(db, {
      organisationId: ORG,
      siteId: SITE,
      version: 1,
    }).then(
      () => {
        throw new Error("Expected getVersion to be rejected");
      },
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(SiteRepositoryError);
    expect((error as SiteRepositoryError).code).toBe("unreadable");
    expect((error as SiteRepositoryError).migrationCode).toBe(
      expected.migration,
    );
  });
});
