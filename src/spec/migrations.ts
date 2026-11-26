import type { MigrationSteps, SpecJson } from "./migrate";

// ---------------------------------------------------------------------------
// 1 -> 2: the real design token schema (P2.1)
// ---------------------------------------------------------------------------

/** Version 2's spacing scale and ratios, copied here on purpose (see above). */
const V2_SPACING_SCALE = [4, 8, 16, 24, 32, 48, 64, 96];
const V2_TYPE_RATIOS = [1.125, 1.2, 1.25, 1.333, 1.414, 1.5];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The listed ratio nearest to `ratio` (the smaller one on a tie). */
function nearestRatio(ratio: number): number {
  let best = V2_TYPE_RATIOS[0]!;
  for (const candidate of V2_TYPE_RATIOS) {
    if (Math.abs(candidate - ratio) < Math.abs(best - ratio)) best = candidate;
  }
  return best;
}

/**
 * A font family reduced to what version 2 allows: letters, digits, spaces and
 * hyphens, starting and ending with a letter or digit, at most 64 characters.
 * `Playfair Display (Variable)` becomes `Playfair Display Variable`. Returns
 * `null` when nothing is left, so the caller keeps the original and the schema
 * reports it (a name is never invented).
 */
function cleanFontFamily(family: string): string | null {
  const cleaned = family
    .replace(/[^A-Za-z0-9 -]+/g, "")
    .replace(/ {2,}/g, " ")
    .slice(0, 64)
    .replace(/^[ -]+|[ -]+$/g, "");
  return cleaned === "" ? null : cleaned;
}

/**
 * Version 1 let tokens be almost anything of the right type. Version 2 pins
 * them to the scales, so this step moves every old value to the nearest
 * allowed one:
 *
 * - `spacing.scale` becomes the fixed scale (4, 8, 16, 24, 32, 48, 64, 96);
 *   a custom step list is replaced, not kept.
 * - `typeScale.baseSize` is rounded to a whole number (it was already 16 to 24).
 * - `typeScale.ratio` becomes the nearest listed ratio.
 * - Font family names lose characters that cannot go into CSS safely.
 * - `motion` is added as `none`: a version 1 site had no animation, and a step
 *   must not change how a stored site behaves.
 *
 * Anything this step does not recognise (a missing or odd-shaped block) is left
 * untouched, so `siteSpecSchema` reports it with its path instead of the step
 * hiding it.
 */
function migrateV1ToV2(spec: SpecJson): SpecJson {
  const design = spec.design;
  if (!isObject(design) || !isObject(design.tokens)) return spec;
  const tokens = design.tokens;

  if (!("motion" in tokens)) tokens.motion = "none";

  if (isObject(tokens.spacing)) tokens.spacing.scale = [...V2_SPACING_SCALE];

  const typeScale = tokens.typeScale;
  if (isObject(typeScale)) {
    if (typeof typeScale.baseSize === "number") {
      typeScale.baseSize = Math.round(typeScale.baseSize);
    }
    if (typeof typeScale.ratio === "number") {
      typeScale.ratio = nearestRatio(typeScale.ratio);
    }
  }

  if (isObject(tokens.fonts)) {
    for (const role of ["heading", "body"]) {
      const font = tokens.fonts[role];
      if (isObject(font) && typeof font.family === "string") {
        const cleaned = cleanFontFamily(font.family);
        if (cleaned !== null) font.family = cleaned;
      }
    }
  }

  return spec;
}

/**
 * The real migration history, one pure step per schema version.
 *
 * Version 1 is the first shape ever saved; version 2 (P2.1) is the first
 * migration. A step is frozen history: it carries its own copy of every value
 * it needs (it never imports the live token lists, which may change later).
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
export const specMigrations: MigrationSteps = {
  1: migrateV1ToV2,
};
