import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  CURRENT_SCHEMA_VERSION,
  SpecMigrationError,
  createMigrator,
  migrateSpec,
  siteSpecSchema,
  specMigrations,
  type SiteSpec,
  type MigrationStep,
  type SpecJson,
  type SpecMigrationErrorCode,
} from "@/spec";
import { at, brokenSpec, validSpec, type Json } from "./helpers";

// ---------------------------------------------------------------------------
// Test-only history. It is NOT the real history (the real chain is empty:
// version 1 is the first shape ever saved). It exists to prove how the runner
// behaves with a chain of two steps:
//
//   v1: `meta.siteName`
//   v2: `meta.title`        (step 1 renames siteName -> title)
//   v3: `meta.name`         (step 2 renames title -> name) = today's shape
//
// Step 2 can only work on the output of step 1, so running them out of order
// or skipping one fails the test.
// ---------------------------------------------------------------------------

const TEST_CURRENT = 3;

/** A spec as the test schemas return it: today's shape, any version number. */
type TestSpec = Omit<SiteSpec, "schemaVersion"> & { schemaVersion: number };

/**
 * The real spec rules (every field, every cross-block rule), but with the
 * version literal moved to `version`. Zod will not let `siteSpecSchema`
 * override its own `schemaVersion` key, so this checks the version itself and
 * then runs the real schema on the same spec stamped with the real version.
 */
function schemaAt(version: number) {
  return z.custom<TestSpec>().superRefine((value, ctx) => {
    if (value?.schemaVersion !== version) {
      ctx.addIssue({
        code: "custom",
        path: ["schemaVersion"],
        message: `Expected schema version ${version}`,
      });
      return;
    }
    const result = siteSpecSchema.safeParse({
      ...value,
      schemaVersion: CURRENT_SCHEMA_VERSION,
    });
    if (!result.success) {
      for (const issue of result.error.issues) {
        ctx.addIssue({
          code: "custom",
          path: issue.path,
          message: issue.message,
        });
      }
    }
  });
}

const testSchema = schemaAt(TEST_CURRENT);

function rename(from: string, to: string): MigrationStep {
  return (spec) => {
    const meta = spec.meta as Json;
    if (!(from in meta)) throw new Error(`meta.${from} is missing`);
    const { [from]: value, ...rest } = meta;
    return { ...spec, meta: { ...rest, [to]: value } };
  };
}

function makeChain() {
  const calls: number[] = [];
  const track =
    (from: number, step: MigrationStep): MigrationStep =>
    (spec) => {
      calls.push(from);
      return step(spec);
    };
  const migrate = createMigrator({
    current: TEST_CURRENT,
    steps: {
      1: track(1, rename("siteName", "title")),
      2: track(2, rename("title", "name")),
    },
    schema: testSchema,
  });
  return { migrate, calls };
}

/** A spec as it looked at test-version `version`. */
function specAtVersion(version: 1 | 2 | 3): Json {
  const spec = validSpec();
  spec.schemaVersion = version;
  if (version !== 3) {
    const meta = at(spec, "meta");
    const name = meta.name;
    delete meta.name;
    meta[version === 1 ? "siteName" : "title"] = name;
  }
  return spec;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function errorOf(run: () => unknown): SpecMigrationError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(SpecMigrationError);
    return error as SpecMigrationError;
  }
  throw new Error("Expected a SpecMigrationError, but nothing was thrown");
}

function expectCode(run: () => unknown, code: SpecMigrationErrorCode) {
  expect(errorOf(run).code).toBe(code);
}

// ---------------------------------------------------------------------------

describe("migrateSpec with the real history (version 1 is current)", () => {
  it("returns a spec of the current version unchanged", () => {
    const input = validSpec();
    const result = migrateSpec(input);
    expect(result).toEqual(input);
    expect(result.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it("returns a new object, not the one it was given", () => {
    const input = validSpec();
    expect(migrateSpec(input)).not.toBe(input);
  });

  it("the result passes siteSpecSchema", () => {
    expect(siteSpecSchema.safeParse(migrateSpec(validSpec())).success).toBe(
      true,
    );
  });

  it("has one registered step for every version before the current one", () => {
    const versions = Object.keys(specMigrations).map(Number);
    expect(versions).toEqual(
      Array.from({ length: CURRENT_SCHEMA_VERSION - 1 }, (_, i) => i + 1),
    );
  });

  it("rejects a spec of the current version that does not validate, with its issues", () => {
    const input = brokenSpec((s) => {
      delete at(s, "meta").name;
    });
    const error = errorOf(() => migrateSpec(input));
    expect(error.code).toBe("invalid_spec");
    expect(error.issues.map((i) => i.path.join("."))).toContain("meta.name");
    expect(error.fromVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it("rejects an unknown key rather than stripping it", () => {
    const input = brokenSpec((s) => {
      s.surprise = true;
    });
    expectCode(() => migrateSpec(input), "invalid_spec");
  });
});

describe("a spec newer than this code is rejected", () => {
  it.each([CURRENT_SCHEMA_VERSION + 1, 999])(
    "rejects schemaVersion %i with a clear error",
    (version) => {
      const input = brokenSpec((s) => {
        s.schemaVersion = version;
      });
      const error = errorOf(() => migrateSpec(input));
      expect(error.code).toBe("future_version");
      expect(error.fromVersion).toBe(version);
      expect(error.currentVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect(error.message).toContain(String(version));
      expect(error.message).toContain(String(CURRENT_SCHEMA_VERSION));
      expect(error.name).toBe("SpecMigrationError");
    },
  );

  it("never runs a step on it, and never tries to read the rest of the spec", () => {
    const { migrate, calls } = makeChain();
    // The rest of this spec is garbage; the version alone decides.
    expectCode(
      () => migrate({ schemaVersion: TEST_CURRENT + 1, anything: [] }),
      "future_version",
    );
    expect(calls).toEqual([]);
  });
});

describe("a missing or malformed version is rejected, never assumed", () => {
  it("rejects a spec with no schemaVersion", () => {
    const input = brokenSpec((s) => {
      delete s.schemaVersion;
    });
    expectCode(() => migrateSpec(input), "missing_version");
  });

  it.each([
    ["a string", "1"],
    ["a decimal", 1.5],
    ["zero", 0],
    ["a negative number", -1],
    ["null", null],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["a boolean", true],
    ["an object", { major: 1 }],
  ])("rejects schemaVersion that is %s", (_label, value) => {
    const input = brokenSpec((s) => {
      s.schemaVersion = value;
    });
    expectCode(() => migrateSpec(input), "invalid_version");
  });

  it("does not mistake meta.version for the schema version", () => {
    const input = brokenSpec((s) => {
      delete s.schemaVersion;
      at(s, "meta").version = CURRENT_SCHEMA_VERSION;
    });
    expectCode(() => migrateSpec(input), "missing_version");
  });

  it.each([null, undefined, [], "spec", 42, true])(
    "rejects %j, which is not an object",
    (input) => {
      expectCode(() => migrateSpec(input), "not_an_object");
    },
  );
});

describe("a test chain of two steps (1 -> 2 -> 3)", () => {
  it("migrates a version 1 spec step by step, in order", () => {
    const { migrate, calls } = makeChain();
    const result = migrate(specAtVersion(1));
    expect(calls).toEqual([1, 2]);
    expect(result.schemaVersion).toBe(TEST_CURRENT);
    expect(result.meta.name).toBe("Acme Bakery");
    expect(result.meta).not.toHaveProperty("siteName");
    expect(result.meta).not.toHaveProperty("title");
  });

  it("starts at the spec's own version: a version 2 spec only gets step 2", () => {
    const { migrate, calls } = makeChain();
    const result = migrate(specAtVersion(2));
    expect(calls).toEqual([2]);
    expect(result.meta.name).toBe("Acme Bakery");
  });

  it("runs no step for a spec already at the current version", () => {
    const { migrate, calls } = makeChain();
    const input = specAtVersion(3);
    expect(migrate(input)).toEqual(input);
    expect(calls).toEqual([]);
  });

  it("proves ordering: each step needs the output of the one before", () => {
    // Step 2 reads `meta.title`, which only step 1 creates. Skipping step 1
    // (or running 2 first) would throw. Reaching a valid result shows the
    // order was 1 then 2.
    const { migrate } = makeChain();
    expect(() => migrate(specAtVersion(1))).not.toThrow();
    const backwards = createMigrator({
      current: TEST_CURRENT,
      steps: {
        1: rename("title", "name"),
        2: rename("siteName", "title"),
      },
      schema: testSchema,
    });
    expectCode(() => backwards(specAtVersion(1)), "step_failed");
  });

  it("the migrated result passes the real spec rules", () => {
    const { migrate } = makeChain();
    const result = migrate(specAtVersion(1));
    expect(testSchema.safeParse(result).success).toBe(true);
    // Same content under the real schema, once the test version is swapped back.
    expect(
      siteSpecSchema.safeParse({
        ...result,
        schemaVersion: CURRENT_SCHEMA_VERSION,
      }).success,
    ).toBe(true);
  });

  it("rejects a migrated spec that does not validate, with the issues and the version it came from", () => {
    const { migrate } = makeChain();
    const input = specAtVersion(1);
    at(input, "meta").siteName = ""; // the new rules need a non-empty name
    const error = errorOf(() => migrate(input));
    expect(error.code).toBe("invalid_spec");
    expect(error.fromVersion).toBe(1);
    expect(error.message).toContain("version 1");
    expect(error.issues.map((i) => i.path.join("."))).toContain("meta.name");
  });

  it("reports a version-3 spec of this chain as newer when the code only knows 2", () => {
    const two = createMigrator({
      current: 2,
      steps: { 1: rename("siteName", "title") },
      schema: schemaAt(2),
    });
    expectCode(() => two(specAtVersion(3)), "future_version");
  });
});

describe("what a step may and may not do", () => {
  it("the runner sets schemaVersion; a step that sets a wrong one is overridden", () => {
    const migrate = createMigrator({
      current: 2,
      steps: { 1: (spec) => ({ ...spec, schemaVersion: 99 }) },
      schema: schemaAt(2),
    });
    const input = validSpec();
    input.schemaVersion = 1;
    expect(migrate(input).schemaVersion).toBe(2);
  });

  it("a step that throws gives step_failed, with the cause and the versions", () => {
    const boom = new Error("boom");
    const migrate = createMigrator({
      current: 2,
      steps: {
        1: () => {
          throw boom;
        },
      },
      schema: schemaAt(2),
    });
    const input = validSpec();
    input.schemaVersion = 1;
    const error = errorOf(() => migrate(input));
    expect(error.code).toBe("step_failed");
    expect(error.cause).toBe(boom);
    expect(error.fromVersion).toBe(1);
    expect(error.message).toContain("1 to 2");
  });

  it.each([null, undefined, [], "text"])(
    "a step that returns %j gives step_failed",
    (value) => {
      const migrate = createMigrator({
        current: 2,
        steps: { 1: (() => value) as unknown as MigrationStep },
        schema: schemaAt(2),
      });
      const input = validSpec();
      input.schemaVersion = 1;
      expectCode(() => migrate(input), "step_failed");
    },
  );
});

describe("the input is never mutated", () => {
  it("leaves a frozen current-version spec untouched", () => {
    const input = deepFreeze(validSpec());
    const snapshot = structuredClone(input);
    expect(() => migrateSpec(input)).not.toThrow();
    expect(input).toEqual(snapshot);
  });

  it("leaves a frozen old spec untouched while migrating it", () => {
    const { migrate } = makeChain();
    const input = deepFreeze(specAtVersion(1));
    const snapshot = structuredClone(input);
    expect(() => migrate(input)).not.toThrow();
    expect(input).toEqual(snapshot);
  });

  it("leaves the input untouched even when a step edits its argument in place", () => {
    const sloppy: MigrationStep = (spec) => {
      const meta = spec.meta as Json;
      meta.name = meta.siteName;
      delete meta.siteName;
      spec.extra = "sloppy";
      delete spec.extra;
      return spec;
    };
    const migrate = createMigrator({
      current: 2,
      steps: { 1: sloppy },
      schema: schemaAt(2),
    });
    const input = specAtVersion(1);
    const snapshot = structuredClone(input);
    expect(migrate(input).meta.name).toBe("Acme Bakery");
    expect(input).toEqual(snapshot);
  });

  it("returns a result that shares no objects with the input", () => {
    const input = validSpec();
    const result = migrateSpec(input) as unknown as Json;
    expect(result.meta).not.toBe(input.meta);
    expect(result.pages).not.toBe(input.pages);
  });

  it("is repeatable: the same input gives equal results", () => {
    const { migrate } = makeChain();
    const input = specAtVersion(1);
    expect(migrate(input)).toEqual(migrate(input));
  });
});

describe("createMigrator checks its chain when it is built", () => {
  const noop: MigrationStep = (spec: SpecJson) => spec;
  const schema = siteSpecSchema;

  it("accepts a complete chain", () => {
    expect(() =>
      createMigrator({ current: 3, steps: { 1: noop, 2: noop }, schema }),
    ).not.toThrow();
    expect(() =>
      createMigrator({ current: 1, steps: {}, schema }),
    ).not.toThrow();
  });

  it("refuses a chain with a missing step", () => {
    expect(() =>
      createMigrator({ current: 3, steps: { 2: noop }, schema }),
    ).toThrow(/from schema version 1 to 2/);
  });

  it("refuses a step that leads beyond the current version", () => {
    expect(() =>
      createMigrator({ current: 2, steps: { 1: noop, 2: noop }, schema }),
    ).toThrow(/"2"/);
  });

  it("refuses a step keyed by something that is not a version", () => {
    expect(() =>
      createMigrator({
        current: 2,
        steps: { 1: noop, 0: noop, [-1]: noop },
        schema,
      }),
    ).toThrow();
  });

  it.each([0, -1, 1.5])("refuses a current version of %s", (current) => {
    expect(() => createMigrator({ current, steps: {}, schema })).toThrow();
  });
});
