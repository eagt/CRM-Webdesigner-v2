# src/spec

The site spec: Zod schemas, the TypeScript types inferred from them, spec versioning (`schemaVersion`, migrations) and the diff utility.

**Principle:** the spec is the single source of truth. Everything that reads or writes a spec validates it with the schemas here.

**Belongs here:** schemas, inferred types, `migrateSpec`, diffing, and pure helpers over a spec.

**Must not:** import from any other `src/` folder (enforced by lint), use React or Next.js, touch the database, or call the network. It must run unchanged in the browser, on the server and in an export build.

## Current contents

- `schema.ts`: `siteSpecSchema` (the whole spec, brief section 5), the block schemas in `specBlocks`, and the inferred types (`SiteSpec`, `Page`, `Section`, ...). Import from `@/spec`.

## Rules for the schema

- **Strict objects.** An unknown key is an error, never silently dropped. Stripping on write would lose data without anyone noticing, and a typo in a field name would pass. When the shape changes, add a migration (P1.3) instead of loosening the schema.
- **No defaults.** Every key is required unless marked `.optional()`, so what is parsed is exactly what is stored.
- **Cross-block rules** live in the `superRefine` on `siteSpecSchema`: ids and slugs are unique, and references (media ids, navigation page ids) resolve. Issues carry the path of the offending item.
- Types are inferred (`z.infer`), never written by hand. `tests/spec/types.test.ts` pins them; `pnpm typecheck` runs it.
- Tests put sample specs in `tests/fixtures/spec/`. Edit a copy of a valid one to make an invalid one (see `tests/spec/helpers.ts`).
