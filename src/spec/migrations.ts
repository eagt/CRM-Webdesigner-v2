import type { MigrationSteps } from "./migrate";

/**
 * The real migration history, one pure step per schema version.
 *
 * Empty for now: schema version 1 is the first shape ever saved.
 *
 * To change the shape in a way that breaks specs saved earlier:
 * 1. Bump `CURRENT_SCHEMA_VERSION` in `version.ts` (say from 1 to 2).
 * 2. Change the schema.
 * 3. Add the step that moves the old shape forward, keyed by the version it
 *    starts from:
 *
 *        1: (spec) => ({ ...spec, renamedKey: spec.oldKey }),
 *
 *    The step does not set `schemaVersion`; the runner does. It never edits
 *    anything outside its argument, and it never reads the clock or the
 *    network.
 * 4. Keep a spec of the old version in `tests/fixtures/spec/` and add a test
 *    that it migrates and validates. Never edit or delete an old step: saved
 *    specs of every version still depend on the whole chain.
 *
 * `createMigrator` refuses to build if a step is missing or extra, so a bump
 * without its step fails on the first import.
 */
export const specMigrations: MigrationSteps = {};
