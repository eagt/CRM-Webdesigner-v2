import { z } from "zod";
import { siteSpecSchema, type SiteSpec } from "./schema";
import { specMigrations } from "./migrations";
import { CURRENT_SCHEMA_VERSION } from "./version";

/** A spec in an unknown, possibly older shape: plain JSON, not yet validated. */
export type SpecJson = Record<string, unknown>;

/**
 * One migration step: moves a spec from schema version N to N + 1.
 *
 * Rules:
 * - Pure. Same input, same output; no clock, no randomness, no network.
 *   (A step that needs a new id must derive it from existing data.)
 * - Returns the migrated spec. It does NOT set `schemaVersion`; the runner
 *   does, so a step cannot forget it or set the wrong number.
 * - The runner hands each step its own deep copy, so a step may edit and
 *   return its argument. The caller's object is never touched.
 * - It receives data in the OLD shape (typed loosely on purpose; the new
 *   `SiteSpec` type does not describe it) and may assume that shape only.
 */
export type MigrationStep = (spec: SpecJson) => SpecJson;

/** Steps keyed by the version they start from: `{ 1: v1 -> v2, 2: v2 -> v3 }`. */
export type MigrationSteps = Readonly<Record<number, MigrationStep>>;

export type SpecMigrationErrorCode =
  /** The input is not a JSON object (null, an array, a string...). */
  | "not_an_object"
  /** There is no `schemaVersion`. Such a spec is rejected, never assumed to be current. */
  | "missing_version"
  /** `schemaVersion` is not a whole number of 1 or more. */
  | "invalid_version"
  /** `schemaVersion` is newer than this code knows. Never guessed at. */
  | "future_version"
  /** A migration step threw, or returned something that is not an object. */
  | "step_failed"
  /** After migrating (or with no migration needed) the spec does not pass the schema. */
  | "invalid_spec";

/**
 * Thrown when a spec cannot be brought to the current schema. `code` says
 * why; the message is safe to show to a team member. The repository layer
 * (P1.6) should treat this as "this stored version cannot be opened", not
 * as a crash.
 */
export class SpecMigrationError extends Error {
  readonly code: SpecMigrationErrorCode;
  /** The version the input claimed, when it had a valid one. */
  readonly fromVersion: number | undefined;
  /** The version this code works with. */
  readonly currentVersion: number;
  /** Schema issues, for `invalid_spec`. */
  readonly issues: readonly z.core.$ZodIssue[];

  constructor(
    code: SpecMigrationErrorCode,
    message: string,
    details: {
      fromVersion?: number;
      currentVersion: number;
      issues?: readonly z.core.$ZodIssue[];
      cause?: unknown;
    },
  ) {
    super(message, { cause: details.cause });
    this.name = "SpecMigrationError";
    this.code = code;
    this.fromVersion = details.fromVersion;
    this.currentVersion = details.currentVersion;
    this.issues = details.issues ?? [];
  }
}

function isPlainObject(value: unknown): value is SpecJson {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface MigratorConfig<S extends z.ZodType> {
  /** The version the schema describes. */
  current: number;
  /** One step per version from 1 to `current - 1`, no gaps, none beyond. */
  steps: MigrationSteps;
  /** Validates the result. Its `schemaVersion` must accept `current`. */
  schema: S;
}

/**
 * Builds a migration runner. The app uses one instance, `migrateSpec`;
 * tests build others with their own steps to prove ordering without
 * inventing real history.
 *
 * Throws at build time (a programmer error, caught on first import) if the
 * chain has a gap or a step beyond `current`.
 */
export function createMigrator<S extends z.ZodType>(
  config: MigratorConfig<S>,
): (input: unknown) => z.output<S> {
  const { current, steps, schema } = config;

  if (!Number.isInteger(current) || current < 1) {
    throw new Error(`Schema version must be a whole number of 1 or more`);
  }
  for (let from = 1; from < current; from++) {
    if (typeof steps[from] !== "function") {
      throw new Error(
        `Missing migration step from schema version ${from} to ${from + 1}`,
      );
    }
  }
  for (const key of Object.keys(steps)) {
    const from = Number(key);
    if (!Number.isInteger(from) || from < 1 || from >= current) {
      throw new Error(
        `Migration step "${key}" does not lead to a known version (current is ${current})`,
      );
    }
  }

  const fail = (
    code: SpecMigrationErrorCode,
    message: string,
    details: {
      fromVersion?: number;
      issues?: readonly z.core.$ZodIssue[];
      cause?: unknown;
    } = {},
  ) =>
    new SpecMigrationError(code, message, {
      ...details,
      currentVersion: current,
    });

  return function migrate(input: unknown): z.output<S> {
    if (!isPlainObject(input)) {
      throw fail("not_an_object", "A site spec must be a JSON object");
    }

    const claimed = input.schemaVersion;
    if (claimed === undefined) {
      throw fail(
        "missing_version",
        "The spec has no schemaVersion, so it cannot be migrated",
      );
    }
    if (
      typeof claimed !== "number" ||
      !Number.isInteger(claimed) ||
      claimed < 1
    ) {
      throw fail(
        "invalid_version",
        "schemaVersion must be a whole number of 1 or more",
      );
    }
    if (claimed > current) {
      throw fail(
        "future_version",
        `The spec is schema version ${claimed}, but this code only understands up to version ${current}. It was probably saved by a newer release; update the app instead of opening it here.`,
        { fromVersion: claimed },
      );
    }

    // Deep copy once, so the caller's object is never touched even by a step
    // that edits its argument. Input is JSON, so this cannot meet a function.
    let spec: SpecJson;
    try {
      spec = structuredClone(input);
    } catch (cause) {
      throw fail("not_an_object", "The spec is not plain JSON data", {
        fromVersion: claimed,
        cause,
      });
    }

    for (let from = claimed; from < current; from++) {
      const step = steps[from]!;
      let next: unknown;
      try {
        next = step(spec);
      } catch (cause) {
        throw fail(
          "step_failed",
          `Migration from schema version ${from} to ${from + 1} failed`,
          { fromVersion: claimed, cause },
        );
      }
      if (!isPlainObject(next)) {
        throw fail(
          "step_failed",
          `Migration from schema version ${from} to ${from + 1} did not return an object`,
          { fromVersion: claimed },
        );
      }
      spec = { ...next, schemaVersion: from + 1 };
    }

    const result = schema.safeParse(spec);
    if (!result.success) {
      throw fail(
        "invalid_spec",
        claimed === current
          ? "The spec does not match the current schema"
          : `The spec does not match the current schema after migrating from version ${claimed}`,
        { fromVersion: claimed, issues: result.error.issues },
      );
    }
    return result.data;
  };
}

/**
 * Brings a stored spec of any known schema version to the current one and
 * returns it validated. Use it on every read of a saved spec (P1.6).
 *
 * - Current version: validated and returned as a new object.
 * - Older version: each step runs in order, then the result is validated.
 * - Newer, missing or malformed version, or anything that does not validate:
 *   throws `SpecMigrationError`. It never guesses.
 *
 * The input is never mutated.
 */
export const migrateSpec: (input: unknown) => SiteSpec = createMigrator({
  current: CURRENT_SCHEMA_VERSION,
  steps: specMigrations,
  schema: siteSpecSchema,
});
