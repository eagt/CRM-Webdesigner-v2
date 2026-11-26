# src/spec

The site spec: Zod schemas, the TypeScript types inferred from them, spec versioning (`schemaVersion`, migrations) and the diff utility.

**Principle:** the spec is the single source of truth. Everything that reads or writes a spec validates it with the schemas here.

**Belongs here:** schemas, inferred types, `migrateSpec`, diffing, and pure helpers over a spec.

**Must not:** import from any other `src/` folder (enforced by lint), use React or Next.js, touch the database, or call the network. It must run unchanged in the browser, on the server and in an export build.

## Current contents

- `schema.ts`: `siteSpecSchema` (the whole spec, brief section 5), the block schemas in `specBlocks`, the cross-block rules, and the inferred types (`SiteSpec`, `Page`, ...). Import from `@/spec`.
- `sections.ts`: `sectionSchema`, a discriminated union on `type` (the 12 core types plus the `blogPost` and `custom` placeholders), `sectionVariants` (allowed variants per type), `sectionTypes`, `sectionRefs` and the types `Section`, `SectionType` and `SectionOf<"hero">`.
- `media.ts`: `mediaItemSchema`, a union of image and video entries (`kind`), the four video sources, and the types `MediaItem`, `ImageMedia`, `VideoMedia`, `MediaKind`.
- `endpoint.ts`: `endpointProblem` and `ownDomainProblem` (why a form endpoint is not allowed, or `null`), and the first-party host lists `FIRST_PARTY_DOMAINS` and `FIRST_PARTY_HOST_PATTERNS`. See "Form endpoints" below.
- `version.ts`: `CURRENT_SCHEMA_VERSION`, the version of the spec shape this code writes (1).
- `migrate.ts`: `migrateSpec(input) -> SiteSpec`, the runner `createMigrator`, the step types and `SpecMigrationError`. See "Schema version and migrations" below.
- `migrations.ts`: `specMigrations`, the real history: one pure step per version. Empty while version 1 is current.
- `primitives.ts`: ids, slugs, URLs, colours and link targets shared by the two files above. Internal; not exported from `@/spec`.

## Rules for the schema

- **Strict objects.** An unknown key is an error, never silently dropped. Stripping on write would lose data without anyone noticing, and a typo in a field name would pass. When the shape changes, add a migration (see below) instead of loosening the schema.
- **No defaults.** Every key is required unless marked `.optional()`, so what is parsed is exactly what is stored.
- **Cross-block rules** live in the `superRefine` on `siteSpecSchema`: ids and slugs are unique, and references (media ids, navigation page ids) resolve. Issues carry the path of the offending item.
- Types are inferred (`z.infer`), never written by hand. `tests/spec/types.test.ts` pins them; `pnpm typecheck` runs it.
- Tests put sample specs in `tests/fixtures/spec/`. Edit a copy of a valid one to make an invalid one (see `tests/spec/helpers.ts`).

## Schema version and migrations

- **`schemaVersion`** is the first key of the spec, outside `meta`. It is the version of the spec's _shape_. `meta.version` is something else: the revision counter of one site. Never mix them up.
- `siteSpecSchema` accepts only the current version. Anything read from storage, an import or an API goes through **`migrateSpec(input)`**, which returns a validated `SiteSpec` or throws `SpecMigrationError`. Never `parse` a stored spec directly.
- **Version 1** is the current shape. Nothing was saved before P1.3, so the earlier drafts of the shape (before `kind` on media and `visual` on hero, about and CTA) need no migration.
- **A spec with no `schemaVersion` is rejected** (`missing_version`), not assumed to be current. No default, same as the rest of the schema. Whatever produces specs (the questionnaire mapping, the scraper mapping, fixtures) must write the field.
- **A spec newer than this code is rejected** (`future_version`) before anything else in it is read. Never guessed at, never downgraded.
- **Steps** are pure functions, one per version, keyed by the version they start from (`specMigrations = { 1: v1 -> v2, ... }`) and applied in order. The runner sets `schemaVersion` after each step; a step does not. Each step gets a deep copy, so the caller's object is never changed. The result is always validated with `siteSpecSchema`.
- **Error codes** (`SpecMigrationError.code`): `not_an_object`, `missing_version`, `invalid_version`, `future_version`, `step_failed` (with `cause`), `invalid_spec` (with `issues`, each with its path). It also carries `fromVersion` and `currentVersion`.
- **Changing the shape** so that an earlier saved spec becomes invalid (renaming or removing a key, tightening a rule, renaming or removing a variant): bump `CURRENT_SCHEMA_VERSION`, change the schema, add the step to `specMigrations`, and keep a spec of the old version in `tests/fixtures/spec/` with a test. Additive changes (an optional key, a new variant) need none of this. `createMigrator` refuses to build with a missing or extra step, so a bump without its step fails on first import. Never edit or remove an old step.
- Tests use `createMigrator` with their own test-only steps (`tests/spec/migrate.test.ts`), so ordering is proven without inventing real history.

## Form endpoints

A form may only post to a third-party service, so an exported site never depends on our servers (core principle 2). `forms[].endpoint` must pass `endpointProblem` (schema level, so `specBlocks.form` checks it alone) and `ownDomainProblem` (in the `siteSpecSchema` `superRefine`, because it needs `meta.domain`). Issues are at `forms.N.endpoint`.

- **Block-list plus https, not an allow-list of providers.** Any form service works (Formspree, Basin, Web3Forms, Getform...). The rule proves an endpoint is not ours, not that it is a real form service.
- **Rejected:** `http://`; a username or password in the URL (it would be saved in the spec and shipped in the exported page); any IP address (this covers loopback, private, link-local, IPv4-mapped IPv6 and the decimal, hex and octal spellings, because the browser's URL parser turns them into one form first); `localhost`, single-label hosts and local-only endings (`.local`, `.internal`, `.lan`...); our hosts; the site's own `meta.domain`, its `www.` form and every subdomain. Relative and `//host` URLs are not absolute URLs, so the URL schema rejects them.
- **Not rejected:** a non-default port on a third-party host. Only the host decides who is contacted, and `localhost:3000` is caught by its host.
- **Our hosts** are `FIRST_PARTY_DOMAINS` (host and subdomains; today `supabase.co`) and `FIRST_PARTY_HOST_PATTERNS` (our Vercel project and team names, whose preview hosts we do not choose). Real host names, not secrets. **When the app gets a custom domain, add it to `FIRST_PARTY_DOMAINS`.**
- **Judged on the text only.** No DNS lookups, because this folder never uses the network. A name that merely resolves to a private address (such as `127.0.0.1.nip.io`) passes here; P9.6 re-checks at export.
- **No version bump:** tightening this rule makes some earlier specs invalid, which the rule in "Schema version and migrations" says needs a bump and a step. Not needed here because no spec had ever been saved when the rule was added (the table is P1.5, the repository P1.6), so nothing existed that could become invalid. Now that specs are stored (`site_versions`, written only by `src/crm/site-repository.ts`), a change like this does need the bump and a step.

## Sections

- Every section has the same envelope (`id`, `type`, `variant`, `content`, `media`, `visible`, `anchorId`). `type` selects the content schema and the allowed variants.
- **Variants are closed lists** (`sectionVariants`). Adding one is additive; renaming or removing one needs a migration.
- **Text is plain text**, never HTML; paragraphs are separated by a blank line. A required text is non-empty. An optional text is absent or non-empty, never `""`.
- **Ids in content** (media, page, form, gallery) are checked in `siteSpecSchema`. A media id used in `content` must also be listed in the section's `media`, so `media` stays a reliable index of what a section uses. `sectionRefs(section)` lists them.
- **Media slots say what they accept.** `visual` (hero, about, CTA) and gallery items take an image or a video; every other slot (logo, avatar, photo, og image, favicon, blog cover...) takes an image only. A video's poster must be an image.
- **Video sources:** `upload` (our storage, copied on export), `url` (client-hosted, link kept), `youtube` and `vimeo` (provider id only, so the renderer builds the embed address itself and no arbitrary iframe address can be stored).
- **Links** live in `navigation`, not in section content (the footer section has none). Buttons target a page, an external URL or an anchor on the same page.
- **Adding a section type:** add its entry to `sectionVariants`, its schema to the union, and a case to `sectionRefs` (the compiler flags a missing case), then add an example and bad-content cases in `tests/spec/`.
- **Placeholders** `blogPost` (P8.4) and `custom` (P8.3) accept only empty content, so nothing can be stored in a shape those tasks may change.
