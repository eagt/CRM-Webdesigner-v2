/**
 * The schema version of the spec shape this code writes and understands.
 *
 * Version 1 is the first shape ever saved (nothing was persisted before
 * P1.3, so earlier drafts of the shape need no migration).
 *
 * Version 2 (P2.1) is the real design token schema: a fixed spacing scale,
 * a closed list of type ratios, whole-pixel body sizes, safe font family
 * names and the required `motion` token. See the step in `migrations.ts`.
 *
 * This is NOT `meta.version`, which counts the revisions of one site.
 *
 * Bump it, and add the step that moves the old shape forward to
 * `specMigrations` in `migrations.ts`, whenever a change would make a spec
 * saved earlier invalid: renaming or removing a key, tightening a rule,
 * renaming or removing a section variant. Additive changes (an optional key,
 * a new variant) do not need a bump.
 *
 * `as const` keeps the literal type, so `SiteSpec["schemaVersion"]` is this
 * exact number and the compiler flags every place that builds a spec by hand
 * after a bump.
 */
export const CURRENT_SCHEMA_VERSION = 2 as const;
