# Webdesigner CRM: Task List

Follows the build order in `docs/project-brief.md` section 8, with one added phase (0, scaffolding) and a few cross-cutting tasks pulled earlier where retrofitting later would be expensive. Those are marked **(pulled forward)**.

**Tenancy decision (2026-11-25):** built for a single agency, but the data model is ready for multiple agencies. Every tenant-owned table carries `organisation_id`, and every RLS policy checks the organisation before the role. The agency is organisation #1. Multi-agency product features wait until a real second agency exists (see "Deferred: multi-agency" at the end).

Task IDs are `P<phase>.<n>`. Each phase ends with a "Done when" check. Work top to bottom; a task may only depend on tasks above it.

**Definition of done (applies to every task):** the code is written, tests for it exist and pass, the full suite and CI are green, and the checkbox is ticked (`- [x]`) in the same pull request, with the task ID in the commit message. A task without passing tests is not done. Full rules are in the "Task tracking", "Branching and pull requests" and "Testing" sections of `CLAUDE.md`.

---

## Phase 0: Project foundation

- [x] **P0.1** Scaffold Next.js (App Router, TypeScript strict) with pnpm. No `any` lint rule (`@typescript-eslint/no-explicit-any` as error).
- [x] **P0.2** Tooling: ESLint, Prettier, Vitest (unit), Playwright (e2e and screenshots). Fill in the `Commands` block in `CLAUDE.md`.
  - Screenshot setup at the required widths is part of P0.2a.
- [x] **P0.2a** Test infrastructure: integration tests run against local Supabase with a reset and seed per run; RLS test helpers that sign in as each role and as a user of a second organisation; axe accessibility checks wired into component tests; Playwright screenshot setup at the required widths; Claude API and scraper mocks or recorded fixtures. One command runs the full suite (typecheck, lint, all tests). One sample test of each kind passes.
- [x] **P0.3** Supabase project setup: local dev via Supabase CLI, migrations folder, generated DB types, `.env.example` (no secrets committed).
  - Local only in the repo. A hosted Supabase project now exists on the free plan but is not linked or migrated yet; see `docs/deployment.md`.
- [x] **P0.4** **(pulled forward)** RLS baseline: every table created from now on has RLS enabled with deny-by-default. A migration test fails if any table lacks RLS.
- [x] **P0.5** CI on GitHub Actions: typecheck, lint, unit, integration (with Supabase), accessibility, screenshot and e2e tests, and build on every PR and push to `main`. A failing check blocks merging.
  - The repo is private, so GitHub branch protection is unavailable on the free plan. Do not set it up; the failing check blocks merging by discipline (see `CLAUDE.md`). CI minutes are limited to 2,000 a month on the free plan, so keep jobs lean.
  - Screenshot baselines are committed per platform (`-darwin` and `-linux`). The `-linux` ones are generated on the CI runner with the baseline workflow; see `docs/testing.md`.
- [x] **P0.6** Vercel project linked with preview deploys per PR.
- [x] **P0.7** Folder conventions: `src/spec` (schema), `src/sections` (components), `src/renderer`, `src/editor`, `src/crm`, `src/ai`, `src/export`.
  - One `README.md` per folder, a "Folder conventions" section in `CLAUDE.md`, and an ESLint import-boundary rule (`no-restricted-imports`, built in, free) with tests in `tests/lint/`.
  - `editor` and `crm` have no import limits yet. Revisit when P4 and P5 show what they actually need.
  - The rule matches the `@/` alias and `../` paths by text. If a check for other import forms is needed, `eslint-plugin-import` (`import/no-restricted-paths`) is already installed through `eslint-config-next`.
  - P2.6 (no hard-coded design values in sections) is a separate lint rule and still open.

**Done when:** a blank app deploys to a Vercel preview from a PR with green CI.

---

## Phase 1: Site spec schema and versioning

- [x] **P1.1** Zod schema for the full spec outline (brief section 5): `meta`, `source`, `design`, `pages[]`, `sections[]`, `mediaLibrary[]`, `galleries[]`, `blog`, `navigation`, `forms[]`, `redirects[]`. Infer TypeScript types from it.
  - Code in `src/spec/schema.ts`, one valid fixture in `tests/fixtures/spec/valid-small.json`, tests in `tests/spec/`. Zod 4.6.7 added (MIT).
  - Unknown keys are rejected (strict objects), and there are no defaults. See `src/spec/README.md`.
  - Placeholders left for later tasks: section envelope (`type` any camelCase word, `content` any JSON object) is replaced by **P1.2**; `schemaVersion` and `migrateSpec` were done in **P1.3**; `forms[].endpoint` accepts any http(s) URL until **P1.4** rejects first-party endpoints; full fixture set is **P1.8**.
  - Placeholders owned by other tasks: token defaults and scales (**P2.1**), `source.questionnaireAnswers` shape (**P3.2**), `design.designMd` shape (**P10.3**).
- [x] **P1.2** Section content schemas as a discriminated union on `type`, with a `variant` field. Define all 12 core types now (Hero, About, Services, Features, Pricing, Testimonials, Team, Gallery, FAQ, Contact, CTA, Footer) plus `blogPost` and `custom` placeholders, so the schema doesn't break later.
  - Code in `src/spec/sections.ts` (plus shared primitives in `src/spec/primitives.ts`); tests in `tests/spec/sections.test.ts`, examples in `tests/spec/section-examples.ts`. Same rules as P1.1: strict objects, no defaults, no new dependency.
  - Variants are closed lists per type (`sectionVariants`). The names are the first proposal; P2.7 and P8.1 build the components and may add variants (additive, no migration).
  - Content ids (media, page, form, gallery) are checked against the spec, and media used in `content` must be listed in the section's `media`.
  - **Video (added to this task):** `mediaLibrary[]` entries now have a `kind`, `image` or `video` (`src/spec/media.ts`). A video has a `source` of type `upload` (our storage), `url` (a file the client hosts), `youtube` or `vimeo` (only the provider's video id is stored, never a raw URL), a required `title`, and optional poster, captions and dimensions. Slots say what they accept: hero, about and CTA `visual` take an image or a video; testimonials have an optional `video`; logos, avatars, photos, item images, favicon, og images and blog covers are image-only; galleries take either. This changed the P1.1 media shape (`kind` is required), which was free to do because nothing is saved yet.
  - Animation is not a per-section field. It should be one design token (for example `motion: none | subtle`) that respects reduced-motion settings; see **P2.1**. Autoplaying background video needs a pause control (WCAG 2.2.2).
  - Placeholders: `blogPost` (**P8.4**) and `custom` (**P8.3**) accept only empty content. Nothing else from P1.3, P1.4 or P1.8 was needed.
  - Not included, to add as optional fields when a section needs them: icons, rich text, per-item ids. Per-item ids (for list items) may matter for the diff in **P1.7**; decide there.
  - The old test "allows any JSON inside section content" asserted the open envelope this task removes; it now asserts that unknown content keys are rejected.
- [x] **P1.3** Spec `schemaVersion` field and a migration runner (`migrateSpec(old) → current`) for future schema changes.
  - Code in `src/spec/version.ts` (`CURRENT_SCHEMA_VERSION = 1`), `migrate.ts` (`migrateSpec`, `createMigrator`, `SpecMigrationError`) and `migrations.ts` (the real step registry, empty for now). Tests in `tests/spec/migrate.test.ts`, `schema.test.ts` and `types.test.ts`. No new dependency.
  - `schemaVersion` is the first top-level key, outside `meta` (`meta.version` stays the revision counter). The schema accepts only the current version, so every read of a stored spec must go through `migrateSpec`.
  - Decisions: the current shape is version 1 (earlier drafts were never saved, so no step). A spec with no `schemaVersion` is rejected, not assumed current. A newer version is rejected before the rest is read. Steps are pure, one per version, applied in order on a deep copy; the runner stamps the version and validates the result with `siteSpecSchema`. See `src/spec/README.md`.
  - Placeholder: the chain in the tests is test-only (two steps, 1 → 2 → 3). Real old-version fixtures arrive with the first real migration; the full fixture set is still **P1.8**, which must give every fixture a `schemaVersion`. **P1.6** calls `migrateSpec` on every read and decides how to show a `SpecMigrationError`.
- [x] **P1.4** Forms schema enforces a third-party endpoint URL (no first-party form handling).
  - Code in `src/spec/endpoint.ts` (`endpointProblem`, `ownDomainProblem`, the first-party host lists), wired into `formSchema` and the `siteSpecSchema` `superRefine` in `schema.ts`. Tests in `tests/spec/endpoint.test.ts` and `types.test.ts`. No new dependency.
  - Decisions: block-list of first-party hosts plus https, so a client can use any form service. Rejected: http, credentials in the URL, any IP address, localhost and local-only names, our Vercel and Supabase hosts, the spec's own `meta.domain` (with `www.` and subdomains). Judged on the URL text only, no DNS. See "Form endpoints" in `src/spec/README.md`.
  - **No `schemaVersion` bump:** nothing persists specs yet (no table, no repository), so no saved spec can become invalid. Once P1.5 and P1.6 exist, a rule change like this needs a bump and a step.
  - Left for later: **P9.6** re-checks every form at export and writes the README guide on changing the endpoint. When the app gets a custom domain, add it to `FIRST_PARTY_DOMAINS` in `endpoint.ts`. Fixtures with bad endpoints are part of **P1.8** (the tests here edit a copy of the valid fixture instead).
- [x] **P1.5** DB tables: `organisations`, `projects`, `sites`, `site_versions` (immutable rows: full spec snapshot, author, timestamp, change summary). Every table except `organisations` has a non-null `organisation_id` foreign key. RLS enabled per P0.4. Seed the agency as organisation #1.
  - Migration `supabase/migrations/20261126133826_core_tables.sql`, tests in `tests/integration/core-tables.test.ts`, types regenerated in `src/types/database.types.ts`. No new dependency.
  - Decisions: uuid ids, `timestamptz`, `jsonb` spec. Every foreign key is `ON DELETE RESTRICT`, so a project or site with versions cannot be deleted (there is no archive path yet; add one when the CRM needs to retire a project). The parent links are composite (`sites(project_id, organisation_id)` → `projects(id, organisation_id)`, same for versions), so a row can never point at a parent of another organisation.
  - A site's current version is its highest `version`: no pointer column. `unique (site_id, version)` doubles as the optimistic-concurrency check for **P4.10**. `author_id` is a non-null FK to `auth.users` (`RESTRICT`: deactivate users, do not delete them; a user-erasure process is an open question). `change_summary` is `text not null default ''`, max 500 characters.
  - `site_versions` is immutable: a trigger rejects `UPDATE`, `DELETE` and `TRUNCATE` (also `TRUNCATE sites CASCADE`) for every role including the owner, and `service_role` has no update, delete or truncate privilege either.
  - What the database enforces about the JSON (kept small): `spec` is an object with a numeric `schemaVersion` and a numeric `meta.version` equal to the row's `version`, and at most 2 MiB of JSON text. Everything else (`migrateSpec` on read, `siteSpecSchema` on write) is **P1.6**. Not enforced: `meta.id` matching the site id (its format is the repository's call).
  - **Deliberately not granted yet:** `anon` and `authenticated` have no table privileges and there are no RLS policies, so only `service_role` (server-side) can reach the four tables. **P5.2** adds `memberships` and **P5.3** adds the policies and the `grant`s to `authenticated` (they must be explicit: the hosted project has automatic grants off). **P5.4** still owns "clients can never delete" in full. No placeholder tables were added for them.
  - Organisation #1 is seeded in `supabase/seed.sql` with id `00000000-0000-4000-8000-000000000001` and name `Agency`. **P1.5a**'s `organisation_settings.organisation_id` references that id.
  - The RLS test helpers still use the test-only fixture schema; the swap to real tables waits for **P5.2** (see `docs/testing.md`).
  - **Once this exists, spec changes that make a stored spec invalid need a `schemaVersion` bump and a migration step** (`src/spec/version.ts`, `migrate.ts`).
- [x] **P1.5a** Organisation settings: `organisation_settings` (agency name, logo, email sender name and address, support contact, feature flags such as client text edits, limits). Nothing agency-specific is hard-coded in the app.
  - Migration `supabase/migrations/20261126140400_organisation_settings.sql`; schema, defaults and `resolveOrganisationSettings` in `src/crm/organisation-settings.ts`; the read `getOrganisationSettings(db, organisationId)` in `src/crm/organisation-settings-repository.ts`; tests in `tests/crm/` (unit) and `tests/integration/organisation-settings.test.ts`; types regenerated. No new dependency.
  - Decisions: `organisation_id` is the primary key (one row per organisation) and an `ON DELETE RESTRICT` foreign key. Columns: `agency_name` (the name clients see; `organisations.name` stays the internal label), `logo_path`, `email_sender_name`, `email_sender_address`, `support_email`, and two small jsonb objects, `features` (`{"clientTextEdits": false}`) and `limits` (`{"maxSites": 100, "maxUploadMb": 50}`). A new flag or limit is a new key in the Zod schema and the defaults, not a migration.
  - What the database enforces: names not blank, at most 100 characters, no control characters (sender name also no quotes or angle brackets, because it goes into an email header); the two addresses use a new `email_address` domain (plain address, at most 254 characters); `logo_path` is a storage path that must start with this organisation's own `org/<organisation_id>/` prefix (the prefix **P4.4** uses), has a file name, no `.` or `..` segment, no backslash, at most 500 characters; `features` is an object of booleans and `limits` an object of whole numbers from 0 to 1,000,000, both at most 2 KiB. Key names are not checked by the database, only by the schema (strict). Every JSON check is wrapped in `coalesce(..., false)`, and a missing key is allowed on purpose (the app fills it from the defaults); the tests cover `{}`, a JSON `null`, and wrong types.
  - The schema is stricter than the database wherever they differ (JS trim, control characters, `maxUploadMb` 1 to 50 because 50 MB is the Supabase Free per-file cap), so anything the schema accepts the database accepts. A shared case list (`tests/helpers/organisation-settings-cases.ts`) runs against both.
  - **Defaults and a missing row:** `getOrganisationSettings` never fails for a missing row; it returns the defaults with the organisation's own name as the agency name. It throws `OrganisationSettingsError` (`not_found`, `query_failed`, `invalid`). The column defaults in SQL and `DEFAULT_FEATURES` and `DEFAULT_LIMITS` in code are two copies of the same values; a test compares them.
  - **Seed, not migration:** organisation #1's settings row is in `supabase/seed.sql`, because organisation #1 is too (a migration cannot reference a row that does not exist yet). See **P1.5b**.
  - **Deliberately not granted yet:** `anon` and `authenticated` have no privileges and there are no policies. `service_role` can select, insert and update, not delete (erasing an organisation is **P5.4a**). The policies per role are **P5.3**; they need the memberships of **P5.2**. Nothing writes settings yet: the admin UI is **P5.6**, which will also need `updated_at` if a change history is wanted (not added: nothing would maintain it).
  - Left to other tasks: sending email, and what happens when `email_sender_address` is `null` (email not configured: nothing may be sent) are **P6.5**; it must quote or strip `agency_name` when it is used as the sender name. Upload, bucket and storage policies for the logo are **P4.4**, which must also clamp uploads to the lower of `maxUploadMb` and the platform cap. `limits.maxSites` and the org-wide `clientTextEdits` switch are not enforced anywhere yet (the brief makes client text edits opt-in per project, so the flag is the organisation-wide master switch).
  - The repository file imports `SupabaseClient` as a type only. `@supabase/supabase-js` is still a dev dependency; whichever task first creates a client in app code (**P1.5b** or **P1.6**) must add it as a real dependency (ask first).
- [x] **P1.5b** Link the hosted Supabase project to the repo and push the migrations to it (`supabase link`, `supabase db push`). Ask the owner first. Add the Supabase variables to Vercel (names from `.env.example`, secret key not `NEXT_PUBLIC_`). See `docs/deployment.md`.
  - `supabase db push` does not run `supabase/seed.sql`, so organisation #1 will be missing on the hosted project. Insert the same row there (or push with `--include-seed`, after checking what else the seed holds) and check it exists. **From P1.5a the seed holds two rows:** the organisation and its `organisation_settings` row (`agency_name` `Agency`, every other column its default). The hosted project needs both, organisation first. The app falls back to defaults if the settings row is missing, but the agency name shown to clients would then be the organisation's internal name. After the push, check both rows exist.
  - Done: project `crm-webdesigner` linked, three migrations pushed, both seed rows inserted and verified by queries (details and the verification list in `docs/deployment.md`). Vercel has `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`; **`DATABASE_URL` is not set** because nothing reads it yet (it probably needs the pooler string on Vercel: confirm in the docs when first needed). No code change and no new dependency: no app code creates a Supabase client yet, so `@supabase/supabase-js` is still a dev dependency (**P1.6** is the first task that must make it a real one; ask first).
- [x] **P1.5c** Supabase keep-alive so the Free project is not paused: a `public.keepalive()` function (returns `now()`, executable by the publishable-key role only) added by migration, and a scheduled GitHub Actions workflow (`supabase-keepalive.yml`, every 3 days at an off-peak minute such as `17 5 */3 * *`, plus `workflow_dispatch`) that calls it through the REST API. Repo secrets `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are added by the owner, never pasted into chat or committed. Costs about 10 Actions minutes a month. Supabase's docs do not say whether automated pings count as activity, so test it and keep the warning email in mind (Supabase emails about a week before pausing). Reason: see "Free-plan hosting limits" in `docs/project-brief.md`.
  - Migration `supabase/migrations/20261126145312_keepalive.sql`, test in `tests/integration/keepalive.test.ts`, workflow `.github/workflows/supabase-keepalive.yml`, types regenerated. No new dependency (the workflow uses `curl`).
  - Decisions: `keepalive()` is `stable`, `security invoker`, empty `search_path`, returns `pg_catalog.now()` and touches no table. Execute is revoked from PUBLIC, `anon`, `authenticated` and `service_role` and granted to `anon` only (the role the publishable key maps to with no user signed in). The secret key (`service_role`) and a signed-in user are refused with `42501`. The five tables are unchanged (RLS on, no policies, no `anon` or `authenticated` privileges), checked on the local stack and on the hosted project.
  - Pushed to the hosted project (owner-approved) and verified by queries and by a real call: publishable key 200 with a timestamp, no key 401, secret key 403 `42501`. The local gateway lets a keyless request through, so that case is only checked by hand on the hosted project.
  - **Not known, and cannot be tested from here:** whether Supabase counts the ping as activity (the docs do not say), and whether the pause warning email exists as the brief assumes. Details and what to do if the warning email arrives are in `docs/deployment.md`. The workflow was linted with actionlint 1.7.12 (shellcheck not available) and its script body was run against the local stack; the first real run is a manual dispatch after the merge (a workflow can only be dispatched once it is on `main`). Cost: about 10 runs a month, about 10 Actions minutes if each job is billed as one minute (see `docs/deployment.md`).
- [x] **P1.6** Spec repository layer: `getSite`, `saveSite` (validates with Zod on read and write, writes a new version row on every save), `listVersions`, `restoreVersion` (creates a new version, never mutates history).
  - From P1.5: create a site and its version 1 in one transaction (a database function called through RPC), because the API cannot span two inserts and a site with no versions is allowed by the schema. A new version must carry `spec.meta.version` equal to its row `version` (the database rejects a mismatch), so `restoreVersion` rewrites `meta.version`, `updatedAt` and `updatedBy` on the copy. Save as an insert of `max(version) + 1`; a unique violation (`23505`) means someone else saved first.
  - Code in `src/crm/sites.ts` (types, `SiteRepositoryError`, the pure rules) and `src/crm/site-repository.ts` (`createSite`, `getSite`, `getVersion`, `listVersions`, `saveSite`, `restoreVersion`); migration `supabase/migrations/20261126154500_create_site_function.sql` (`create_site`); types regenerated. Tests: `tests/crm/site-repository.test.ts` (unit, with `tests/helpers/fake-supabase.ts`) and `tests/integration/site-repository.test.ts` (with `tests/helpers/site-fixtures.ts`). The full API is in `src/crm/README.md`.
  - **New dependency (approved):** `@supabase/supabase-js` moved from `devDependencies` to `dependencies` (MIT, as are its sub-packages). No client factory yet: every function takes the client as an argument and `src` only imports its types, so the first route or server action that needs a client adds the factory (env keys, server-only guard).
  - Decisions: `create_site` is `security invoker`, executable by `service_role` only (explicit revoke and grant). `createSite` generates the site id and writes it into `meta.id`. The repository owns `meta.version`, `updatedAt`, `updatedBy` (set on every write; `meta.id` must match the site on save and restore). `saveSite` takes the `baseVersion` the editor loaded: a different current version is a typed `conflict` (nothing written), and a race between two saves is caught by the unique `(site_id, version)`, so numbers are never skipped. `restoreVersion` restores onto whatever is current. `listVersions` is newest first, without specs, default 100 and at most 1000. A stored version that is too new or invalid is `unreadable` (with `migrationCode`), not a crash. Every function takes the organisation, and another organisation's site is `not_found`.
  - **Not testable yet:** an old `schemaVersion` migrated on read, end to end, because version 1 is the only version (the migration chain is empty). The test proves that every read goes through `migrateSpec` (a spy with a stand-in result) and the runner itself is tested in `tests/spec/migrate.test.ts`. **When the first real migration step lands, add a stored version-1 spec to the integration test that reads back as version 2.**
  - **Test data:** the integration tests commit their rows (they go through the API) and remove them in `afterAll`, as the table owner with the immutability trigger switched off inside one transaction (test-only, local; see `docs/testing.md`). Leaving them would break `rls-helpers.test.ts` (asserts no `auth.users`) and `core-tables.test.ts` (organisation #1 is the only organisation), and file order is not fixed.
  - Left to other tasks: version diff (**P1.7**), more fixtures (**P1.8**), the editor's conflict UI (**P4.10**), history paging (**P4.8**), a `createProject` function and screens (**P4.1** or the CRM tasks), policies and grants to `authenticated` (**P5.3**). A spec saved by an older release is migrated on read, but its stored row is never rewritten (history is immutable).
- [x] **P1.7** Version diff utility (which sections/fields changed between two versions) for history views later.
  - Code in `src/spec/diff.ts` (`diffSpecs(before, after)`, `isSpecDiffEmpty`, `REVISION_META_KEYS` and the result types, exported from `@/spec`); tests in `tests/spec/diff.test.ts`; rules in "Version diff" in `src/spec/README.md`. Pure, no dependency, no database or repository change (nothing to push to the hosted project).
  - Decisions: **`meta.version`, `updatedAt` and `updatedBy` are ignored** (the repository rewrites them on every write, so they carry no content change; a restamp-only pair diffs as empty, and author, time and number are already on `SiteVersion`). Sections are matched by `id` site-wide, so moving one (within a page or to another page) is `moved`, never removed plus added; pages, media, galleries, forms and blog posts by `id`, redirects by `from`. **List items in content have no id and are aligned by content, not by position** (an inserted item is one `added`, an edited item is the changed field); reordering a list shows as removed plus added. Moves are the minimum (items outside the longest run that kept its order). Result is plain JSON, copies only, order stable and independent of key order.
  - Left to other tasks: the history panel and diff view (**P4.8**), the conflict UI (**P4.10**). If per-item ids are later added to section content (optional, additive), matching by them is a change inside `diff.ts` only. P1.8 may reuse `build()` in `tests/spec/diff.test.ts` when it makes the fixture set.
- [x] **P1.8** Fixtures: 2 to 3 valid example specs plus invalid ones; unit tests for schema, migrations, and versioning.
  - Fixtures in `tests/fixtures/spec/`: `valid-small.json` (P1.1, unchanged), `valid-studio.json` (origin `url`, upload and `url` videos, a gallery mixing images and a video, two forms, tokens and template `modern`) and `valid-restaurant.json` (origin `questionnaire`, `youtube` and `vimeo` videos, a blog with two published posts and a draft, `blogPost` and `custom` placeholders, an uploaded body font, template `warm-classic`), plus 18 files in `invalid/`, each `valid-small.json` broken in one rule family. Loader and the table of what each invalid fixture must report: `tests/spec/fixtures.ts`. Tests: `tests/spec/fixtures.test.ts` (unit, 124 tests) and `tests/integration/spec-fixtures.test.ts` (local stack). No schema, repository or database change was needed (no fixture exposed a bug), so no `schemaVersion` bump and nothing for the hosted project. No new dependency.
  - Decisions: the invalid fixtures are plain, complete specs (so any boundary can take them as they are); their expected issue paths are asserted as an exact set, so a fixture that breaks a second rule fails. The three valid fixtures together are tested to cover every section type **and every variant** (28), both media kinds and all four video sources, hidden and anchored sections, a nested page slug, all six form field types, both link kinds in both navigation areas, both origins, all three site statuses, and a different template, colours, fonts, type scale, radius, shadows and button style in each. `build()` in `tests/spec/diff.test.ts` and `tests/spec/section-examples.ts` stay: 1,200 lines of diff tests depend on their exact ids, and the fixtures are standalone files. The helpers `reverseKeys` and `deepFreeze` moved from `diff.test.ts` to `tests/spec/helpers.ts` so both files share them (no test changed).
  - Boundaries covered per invalid fixture: `siteSpecSchema`, `migrateSpec` (right error code), `createSite` and `saveSite` (`invalid`, same paths, no query), read from storage (`unreadable` with the migration code), and the database (a spec with no `schemaVersion` cannot be stored: `site_versions_spec_shape`). Per valid fixture: schema, `migrateSpec` (unchanged), JSON round trip with reversed key order, empty diff against itself and a repository restamp, and, against the real database, create, save twice, `getVersion` twice, `diffSpecs` between them, `restoreVersion`, `listVersions` newest first, history unchanged, and a stale save refused (`conflict`).
  - Left for later: old-version fixtures. `tests/fixtures/spec/old-versions/v<N>-<name>.json` is the place; `fixtures.test.ts` fails when `CURRENT_SCHEMA_VERSION` is raised without one for every older version, so the first real migration cannot skip it. Add the stored version-1 spec to the integration test then (P1.6 note).

**Done when:** a spec can be saved, versioned, diffed and restored, and an invalid spec is rejected at every boundary.

---

## Phase 2: Design token layer and first core sections

- [x] **P2.1** Token schema and defaults: colours, fonts, modular type scale, spacing scale (4, 8, 16, 24, 32, 48, 64, 96), radius, shadows, button style.
  - Code in `src/spec/tokens.ts` (schema, the scales as exported constants, `DEFAULT_TOKENS`, `createDefaultTokens()`, token types; exported from `@/spec`, and moved out of `schema.ts`); the 1 → 2 step in `src/spec/migrations.ts`; `schemaVersion` is now **2**. Tests: `tests/spec/tokens.test.ts` (87), `tests/spec/migrations.test.ts` (50), new cases in `schema.test.ts`, `fixtures.test.ts`, `types.test.ts`, and a stored version-1 spec in `tests/integration/spec-fixtures.test.ts`. Rules: "Design tokens" in `src/spec/README.md`. No new dependency, no database change (nothing for the hosted project).
  - Decisions: **(1) `spacing.scale` is kept in the spec but pinned** to exactly 4, 8, 16, 24, 32, 48, 64, 96 (one message at `design.tokens.spacing.scale`; the type is a tuple). **(2) `typeScale.ratio` is one of six musical ratios** (1.125, 1.2, 1.25, 1.333, 1.414, 1.5) and **`baseSize` a whole number 16 to 24**, so the editor can only offer scale steps. **(3) Font family names are restricted** to letters, digits, spaces and hyphens (max 64), because they will be written into CSS and a font request address (P2.4, P2.5); quotes, braces and semicolons are refused. **(4) New required token `motion`: `none | subtle`** (the P1.2 note); the renderer must also honour `prefers-reduced-motion`. **(5) Colours, `radius`, `shadows` and `buttonStyle` are unchanged** (the palette and contrast rules are P2.2 and P2.3; adding optional keys later is additive). **(6) Defaults are code, not schema:** neutral blue and grey on white, Inter, major third on 16px, `md` corners, `sm` shadow, solid buttons, subtle motion.
  - **`schemaVersion` bump 1 → 2.** Specs are stored now (`site_versions`), and the pinned scale, the closed ratio list, whole-pixel sizes, the font rule and the required `motion` all make some version 1 specs invalid. The step snaps old values to the nearest allowed one (spacing replaced by the fixed scale; ratio to the nearest listed; size rounded; unsafe characters removed from font names; `motion: none` added, so a stored site does not start animating). It never invents a font name and leaves anything it does not understand for the schema to report. Old fixtures: `old-versions/v1-studio.json` and `v1-loose-tokens.json`. No row in the hosted project holds a spec, and stored rows are never rewritten anyway (history is immutable).
  - **The three valid fixtures:** by the README rules two of them stay valid as they are (`valid-small`, `valid-restaurant`: base sizes 16 and 18, ratios 1.25 and 1.333 are on the scales); `valid-studio` had a custom spacing scale (`[4, 8, 12, ..., 128]`), so it is not valid at version 2. All three were moved to `schemaVersion` 2 with a `motion` value (`subtle`, `none`, `subtle`), `valid-studio` got the fixed scale, and its old form is kept as `old-versions/v1-studio.json`. The invalid fixtures were moved to version 2 too (`future-schema-version` is now 99); four new ones cover the new rule families: `spacing-not-fixed-scale`, `type-scale-off-scale`, `bad-font-family`, `bad-motion`.
  - Tests changed, not deleted: the schema test "a fractional spacing step" now expects the issue at `spacing.scale` (one issue for the whole scale, not per step); the diff test "reports an added spacing step" became "reports an added list item in design.designMd" (the scale can no longer grow, designMd is the list left in the design block) plus a new "reports a changed token by its path"; "rejects schemaVersion 2" now rejects `CURRENT - 1` (2 is current); two repository tests that used 1 and 2 as the "current" and "newer" versions now use `CURRENT_SCHEMA_VERSION` and `+ 1`.
  - Left for later: **P2.2** and **P2.3** must test that `DEFAULT_TOKENS` colours pass AA (they do by hand: text 16.1:1, primary 6.7:1, secondary 6.05:1 and every state colour at least 4.65:1 on white; no checker exists yet). **P2.4** owns the type scale step names and the fluid viewport range (the schema holds only `baseSize`, `ratio`, `fluid`), the CSS for every token step, and the `prefers-reduced-motion` rule for `motion`. **P2.5** owns the curated family list (uploaded font names follow the same rule) and may add an optional category for fallback stacks. `design.template` and `design.designMd` are still placeholders (**P3.5**, **P10.3**).
- [x] **P2.2** Palette generator: one primary colour → full palette (secondary, background, text, states).
  - Code: `generatePalette(primary)` and `PALETTE_CONTRAST` in `src/spec/palette.ts` (exported from `@/spec`), colour maths in `src/spec/color.ts` (internal). Tests: `tests/spec/palette.test.ts` (56 cases, several sweeping 4,096 primaries) and `tests/spec/color.test.ts` (24). Rules: "Palette generator" in `src/spec/README.md`. No new dependency, no schema change (no `schemaVersion` bump), no database change.
  - Decisions: **(1) Lives in `src/spec`**: it is pure maths over the `colors` tokens, imports no other `src/` folder, and the editor, the questionnaire mapping (P3.4) and the DESIGN.md import can all use it with no change to `importBoundaries`. **(2) OKLCH, not HSL**: lightness is perceptual and hue does not shift when it changes, so "readable version of this colour" is one number to search; out-of-gamut colours lose chroma, never hue or lightness. **(3) `primary` is returned as chosen** (lower-cased), never adjusted; making it usable is P2.3. **(4) Light page only**: background is a near-white tint of the primary (lightness 0.99); no dark theme. **(5) Text, secondary and each state are the lightest colour that reaches a target on the background**, measured on the stored hex: text 14:1, secondary 6:1, states 4.8:1 (above AA's 4.5:1 so a checker that rounds differently still agrees). **(6) States have fixed hues** (green 145°, amber 75°, red 27°, blue 250°) so they keep their meaning whatever the brand; they are not moved away from a primary that shares their hue. **(7) Secondary is the primary's hue, muted** (30% of its chroma), not a second brand hue. **(8) A non-hex input throws `RangeError`** (validation belongs at the boundary, with `hexColorSchema`); every valid hex gives a valid palette.
  - Contrast reasoning is kept deliberately simple: one private WCAG 2.2 formula (`contrastRatio` in `color.ts`, checked in tests against reference numbers: 21:1, `#767676` at 4.54:1 and the P2.1 hand figures) used only to tune and to test. It is not a checker: there is no pass/fail API, no auto-adjust and no warning.
  - Closes the P2.1 note for `DEFAULT_TOKENS`: a test now shows the defaults pass AA on their background in code (text, secondary and all four states, plus the primary on the background and with white text). `DEFAULT_TOKENS` is not generated from the generator (its values stay as chosen in P2.1); a test pins that both have the same shape.
  - Left for **P2.3**: build the public checker on `color.ts` (`relativeLuminance`, `contrastRatio`), and check what the generator leaves open: the primary on the background (links, outline buttons, 4.5:1) and white text on a solid primary button, non-text contrast (3:1), and a primary too close to the background (a pale yellow gives a valid palette whose primary the checker must flag or adjust). For **P3.4**: call `generatePalette` with the brand colour; for **P4.5**: offer the primary, show what P2.3 flags.
- [x] **P2.3** Contrast checker (WCAG 2.2 AA, 4.5:1 text) with auto-adjust of shade and a warning API.
  - Where: `src/spec/contrast.ts`, tests in `tests/spec/contrast.test.ts`; details in `src/spec/README.md` ("Contrast checker"). No schema change, no `schemaVersion` bump, no migration, no new dependency.
  - API (exported through `@/spec`): `checkContrast(colors)` (report: `passes`, `findings`, `checked`), `adjustShade(hex, against, required)`, `contrastWarnings(colors)` (findings + message + suggested shade), `adjustColors(colors)` (a corrected copy), `CONTRAST_REQUIREMENTS`, `CONTRAST_CODES`, `WCAG_CRITERIA`, `contrastRatio` and the types.
  - Decisions: **(1) Eight pairs, each a colour on the `background` token:** text, secondary, primary and the four states at 4.5:1 (1.4.3), plus the primary at 3:1 (1.4.11, borders, focus rings, icons). **(2) The label of a solid primary button is the `background` colour**, so it is the same pair as the primary on the page (the ratio is symmetric); no `onPrimary` token and no separate check. **(3) A pair passes on its unrounded ratio** (4.499 fails 4.5); messages floor to two decimals. **(4) `adjustShade` keeps hue and chroma, moves only OKLCH lightness** in steps of 0.0025, darker or lighter by the smaller move (darker on a tie), measured on the stored hex; `unreachable` is a status, not an exception. **(5) 4.5:1 is reachable on any background** (black or white has at least 4.58:1), so every failure the checker reports has a suggestion. **(6) The checker only reports**; `adjustColors` is a separate explicit function that returns a copy and leaves the background alone. **(7) Public names:** `contrastRatio` is public (the editor wants a live ratio); the rest of `color.ts` stays internal. **(8) Large text (3:1) is not applied**: one strict rule, since sections do not know which text is large.
  - Closes the P2.2 notes: a pale yellow primary (`#ffff00`, `#ffffcc`) is flagged for both primary checks, a mid grey only for 4.5:1; over the 4,096-colour grid every generated palette passes except for its primary, which is flagged exactly when it is under the ratio; `adjustColors(generatePalette(p))` always passes.
  - Left for later: **P3.4** calls `adjustColors(generatePalette(brand)).colors` (no person to ask); **P4.5** renders `contrastWarnings` beside the colour fields and offers the suggestion; **P11.1** decides which findings block publishing. **P2.9** decides whether a focus-ring colour or an input-border colour needs its own token (an optional key is additive; the primary's 3:1 check is the stand-in).
- [x] **P2.4** Tokens → CSS custom properties; fluid type with `clamp()`, body text at least 16px; breakpoints 640/768/1024/1280/1536 (+ optional 480).
  - Where: `src/renderer/tokens-css.ts`, `src/renderer/type-scale.ts` (exported from `@/renderer`) and `src/spec/breakpoints.ts`; tests in `tests/renderer/tokens-css.test.ts`; details in `src/renderer/README.md` ("Tokens to CSS"). No schema change, no `schemaVersion` bump, no migration, no new dependency, no boundary change.
  - API: `tokensToCss(tokens)` (the stylesheet), `tokensToCssVariables(tokens)` (name to value), `typeScaleSteps`, `typeStepValue`, `RADIUS_VALUES`, `SHADOW_VALUES`, `MOTION_VALUES`; in `@/spec`: `BREAKPOINTS`, `OPTIONAL_BREAKPOINTS`, `MIN_VIEWPORT`, `breakpointQuery`.
  - Decisions: **(1) Builder in `src/renderer`, breakpoints in `src/spec`.** The renderer README names token-to-CSS output; `export` may import `renderer`, so the export reuses it. The breakpoints are needed by `sections` too, which may not import `renderer`. **(2) Safe by construction:** the builder parses with `tokensSchema` and throws `RangeError` (with the token paths) on anything invalid, so a hostile font or colour never reaches the output; valid tokens never throw. **(3) Seven type steps** `sm, base, lg, xl, 2xl, 3xl, 4xl` (`4xl` is the page heading); `sm` is floored at 14px. **(4) The body is never fluid:** `base` is exactly `baseSize` (16 to 24) at every viewport. Steps above it grow linearly from half their distance above the body at 320px to full size at 1280px (`clamp()` with a `rem` + `vw` preferred value, so zoom and font settings work); `fluid: false` uses the full size everywhere. **(5) Sizes and spacing are in `rem`.** **(6) Names:** `--color-*`, `--font-*`, `--text-*`, `--leading-*`, `--space-<px>`, `--radius-control|surface`, `--shadow-surface|raised`, `--button-bg|fg|border`, `--motion-duration|distance|easing`; `radius` and `shadows` each map to two semantic values so `full` makes buttons pills without turning cards into stadiums. **(7) Reduced motion** is written for every `motion` value: motion properties to zero and animation, transition and smooth scroll cut short. **(8) One `body` rule** (font, size, colours, line height) so the 16px guarantee is applied, not only defined. **(9) Breakpoints are constants, not custom properties** (CSS cannot use a variable in `@media`).
  - Left for later: **P2.5** loads the fonts and may pick the fallback stack by category (today `system-ui, sans-serif`); **P2.6** should allow exactly the `BREAKPOINTS` numbers in `@media` and the `--*` names above; **P2.8** decides how the stylesheet is injected into a page (a `<style>` in the head for the live site and the export); **P2.9** checks the `soft` button (8% tint, text colour label) and focus rings for contrast, and the 44px targets; **P2.10** shows how `fluid: false` large steps look at 320px.
- [x] **P2.5** Curated Google Fonts list with heading/body pairings and font-mood tags (modern, classic, playful).
  - Where: `src/spec/fonts.ts` (exported from `@/spec`), the fallback by category in `src/renderer/tokens-css.ts`; tests in `tests/spec/fonts.test.ts` (new) and `tests/renderer/tokens-css.test.ts`; rules in `src/spec/README.md` ("Curated fonts"). No schema change, no `schemaVersion` bump, no migration, no new dependency, no boundary change, nothing for the hosted project.
  - API: `CURATED_FONTS` (31 families), `FONT_MOODS`, `FONT_PAIRINGS` (17), `findCuratedFont`, `isCuratedFamily`, `curatedFontsByMood`, `fontPairingsByMood`, `pairingToFonts`, `fontFallbackStack`, `FONT_FALLBACKS`, `googleFontsCssUrl`, `uncuratedGoogleFonts`, `CURATED_FONT_LICENSE`.
  - Decisions: **(1) Lives in `src/spec`**: pure data and helpers, imports only a type from `tokens.ts`, and every consumer (editor, questionnaire, `src/ai` which may import only `spec`, renderer, export) may import `spec`, so `importBoundaries` is unchanged. **(2) The schema does not use the list.** A `google` font outside it stays valid and uploads keep their own names; tightening would invalidate stored specs (a bump) for no safety gain, because the one dangerous use (the request address) is guarded by the list itself. **(3) A family may carry several moods** (Poppins: playful and modern), so a questionnaire answer can match widely; a pairing needs both families to carry its mood. Families also have `roles` (display faces are heading-only) and a `category` (`sans-serif` or `serif`). **(4) Fallback by category, not stored in the spec:** a listed serif family falls back to `Georgia, "Times New Roman", serif`, everything else to `system-ui, sans-serif`; uploads and unlisted families get the sans stack. An optional `category` on uploaded fonts is additive and left to **P10.5**. The default tokens' stylesheet is unchanged (Inter is sans), so the P2.4 snapshot did not move. **(5) Request address:** Google Fonts CSS API v2, built only from the list's own strings, `display=swap`, weights 400 and 700 (400 only for DM Serif Display), no italics; an unlisted or hostile `google` family throws `RangeError`; uploads are never requested. **(6) The 31 families were checked, not recalled:** each one was found in the `ofl/` folder of the official `google/fonts` repository (`METADATA.pb`: licence OFL, category, weight range; 400 and 700 are inside every range except DM Serif Display, which is 400 only), on 2026-11-26.
  - **Cost and licence check (official sources, 2026-11-26).** *Confirmed:* the `google/fonts` README says most fonts use the SIL OFL 1.1, some Apache 2, the Ubuntu fonts the Ubuntu Font Licence, and that "all the fonts available here are licensed with permission to redistribute, subject to the license terms, you can self-host" (https://github.com/google/fonts, README); the OFL FAQ and site say OFL fonts may be used on websites and in commercial work, bundled in software and redistributed, but not sold on their own, and that a Reserved Font Name may apply to modified versions (https://openfontlicense.org/ofl-faq/, https://openfontlicense.org/); the CSS API is used with no API key in Google's example (https://developers.google.com/fonts/docs/getting_started), and its URL grammar is on https://developers.google.com/fonts/docs/css2; only the separate Developer API (font metadata) needs a key (https://developers.google.com/fonts/docs/developer_api), and this project does not use it. *Not confirmed (the Google FAQ and privacy pages did not render for our fetch tool, and the pages that did say nothing on it):* the words "free" for the CSS API, any usage limit or quota, and what a visitor's browser sends to Google (the technical-considerations page only shows the response depends on the browser's user agent). I did not fill these from memory. Nothing here needs an account, an API key or a dependency, and the licences are free.
  - **How a visitor's browser gets the font (decision and trade-off).** *Editor preview and the live site, for now:* the Google CSS API address from `googleFontsCssUrl` in a `<link>` (P2.8 injects it). Trade-off: easy and no storage, but the visitor's browser contacts Google, and the privacy and quota statements above are unconfirmed. *The exported site: self-hosted files, never Google.* The OFL allows redistribution with the licence text, so the export (new task **P9.10**) fetches each used family's files at export time, writes `@font-face` rules with relative URLs and ships the OFL text and copyright notice; the exported site then makes no request to Google and runs offline (checked by P9.9). Trade-off: the export step needs the network once, on our server. **P11.1/P11.2** should decide whether the published site self-hosts too (it removes the Google request and the unconfirmed privacy question at the cost of storing and serving the files); this note is the reason to look at it.
  - Left for later: **P2.8** injects the stylesheet and the `<link>` and should check `uncuratedGoogleFonts` before calling `googleFontsCssUrl` (it throws on an unlisted family); **P3.4** maps font mood to `FONT_PAIRINGS[0]` of the mood and a typed font name through `findCuratedFont` (an unlisted name falls back to the mood's pairing and the user is told); **P4.5** offers `curatedFontsByMood`/`fontPairingsByMood`; **P7.x** snaps a scraped font to the list or keeps it as an unlisted `google` font and reports it; **P10.3** snaps DESIGN.md fonts the same way; **P10.5** (upload) may add an optional `category`.
- [ ] **P2.6** Lint rule or check that section components contain no hard-coded colours, fonts or spacing.
- [ ] **P2.7** Build 4 core sections mobile-first: **Hero, About/Services, Contact (with third-party form), Footer**. Each has at least 2 variants.
- [ ] **P2.8** Site renderer: spec → pages → sections. **(pulled forward)** Must be able to render statically (no runtime calls to our servers), so export in phase 9 reuses it.
- [ ] **P2.9** Accessibility baseline: 44px touch targets, visible focus states, semantic landmarks; axe checks in tests.
- [ ] **P2.10** **(pulled forward)** Screenshot tests at 320, 360, 390, 430, 768, 1024, 1280px for every section variant.

**Done when:** a fixture spec renders as a responsive, AA-compliant site with screenshot tests passing.

---

## Phase 3: Questionnaire path

- [ ] **P3.1** Questionnaire steps and UI: business basics, services, audience, tone, pages wanted, **Brand style** (logo, brand colour, font mood, optional named font).
- [ ] **P3.2** Store answers in `source.questionnaireAnswers` (kept for re-generation).
- [ ] **P3.3** Claude API integration: server-side client, prompt to map answers → spec (structured output), validated with Zod; retry/repair on invalid output.
- [ ] **P3.4** Brand style → tokens (palette generator, font pairing by mood).
- [ ] **P3.5** First template: preset token bundle + section variants + default section order.
- [ ] **P3.6** Generation flow UX: progress state, error handling, regenerate one section or the whole site.
- [ ] **P3.7** Cost and rate limits for AI calls; log token usage per project.
- [ ] **P3.8** Spam protection on the public questionnaire (Turnstile or hCaptcha), if exposed publicly.
- [ ] **P3.9** e2e test: questionnaire → saved v1 spec → rendered preview.

**Done when:** a user completes the questionnaire and sees a rendered, versioned site in minutes.

---

## Phase 4: Editor

- [ ] **P4.1** Editor shell: page list, section list, live preview pane.
- [ ] **P4.2** Section reorder (drag and drop + keyboard accessible), add section from library, change variant.
- [ ] **P4.3** Inline/side-panel copy editing driven by each section's content schema (forms generated from Zod).
- [ ] **P4.4** Media library: upload to Supabase Storage under an `org/<organisation_id>/` path prefix with storage RLS scoped to the organisation, alt text (required), dimensions, credit/licence note; responsive image sizes.
  - Video (spec support is in P1.2): the editor accepts a YouTube or Vimeo link (store only the id), a direct file URL, or an upload. **Free-plan limits to enforce and warn about** (Supabase Free, checked 2026-11-26 in the official docs): 50 MB per file (cannot be raised on Free), 1 GB storage shared by all media, 5 GB egress and 5 GB cached egress. Use resumable (TUS) uploads for files over 6 MB (6 MB chunks). What Free does when a limit is exceeded is not stated in the docs, so warn early. Captions are required for video with sound (WCAG 1.2.2); the editor asks, and the publish gate (P11.1) checks. Longer videos should be an embed or a URL on the client's own host. No second free storage host was found that is safe under the free-only rule (R2 and B2 can charge and do not state a card is unnecessary; Vercel Blob cannot charge but stops for 30 days at its limit). Revisit only if the limits bite.
- [ ] **P4.5** Design token editor: pick from scales only (no free-form values); contrast warnings inline.
- [ ] **P4.6** Device previews: phone, tablet, desktop.
- [ ] **P4.7** Save model: autosave drafts, explicit "save version" with summary; undo/redo in session.
- [ ] **P4.8** Version history panel: list, diff view, restore.
- [ ] **P4.9** Navigation, SEO defaults and per-page SEO overrides editing.
- [ ] **P4.10** Concurrency guard: detect and warn when two people edit the same site (optimistic version check).

**Done when:** the team can reorder sections, edit copy and tokens, preview on three devices, and restore old versions.

---

## Phase 5: Auth and roles

- [ ] **P5.1** Supabase Auth: email magic link and/or password; invite flow.
- [ ] **P5.2** Data model: `memberships` (organisation_id, user, role: admin / team / client; a role is held per organisation, not globally), `project_assignments`, `section_grants`, `capability_grants` (design tokens, add/reorder, delete, publish, restore).
- [ ] **P5.3** RLS policies implementing the brief's permissions table for every table (projects, sites, versions, media, comments). Each policy checks organisation membership first, then role and grants, via shared SQL helper functions (e.g. `is_org_member(org_id)`, `has_role(org_id, role)`).
- [ ] **P5.4** Enforce "clients can never delete" at DB level (no DELETE policy for clients, plus trigger guard on spec updates that remove sections/content).
- [ ] **P5.4a** Archive instead of delete: add a nullable `archived_at` to `projects` and `sites` (hidden from lists, history untouched, clients still export). Foreign keys stay `ON DELETE RESTRICT`, so a project or site with versions can never be deleted by accident. Also define the erasure process for a genuine "delete everything for this client" or user-erasure request (a reviewed one-off function or migration that, for example, anonymises `site_versions.author_id`), since `site_versions` is immutable and `author_id` is non-null. Added while finishing P1.5.
- [ ] **P5.5** Section-level grants for team members enforced on save (server validates the diff against grants, not only the UI).
- [ ] **P5.6** Admin UI: manage users, invites, assignments and grants.
- [ ] **P5.7** UI gating matches permissions (hide/disable actions), as a second layer after RLS.
- [ ] **P5.8** RLS test suite: one test per row of the permissions table, per role. Include cross-organisation tests: seed a second test organisation and prove no user can read or write the other organisation's rows or files.

**Done when:** every row of the permissions table is enforced in Postgres and covered by a test.

---

## Phase 6: Client review

- [ ] **P6.1** Client portal: list own projects, view preview, view version history (read-only).
- [ ] **P6.2** Comments pinned to a section (and optionally a point on the preview), threaded, resolvable.
- [ ] **P6.3** Project-level notes.
- [ ] **P6.4** Review states: request review → approve / request changes, recorded per version.
- [ ] **P6.5** Transactional email (Resend or Postmark): review requested, comment added, changes approved. Sender name, logo and footer come from `organisation_settings`.
- [ ] **P6.6** In-app notifications/activity feed per project.

**Done when:** a client can comment on sections and approve or request changes, and the team is notified.

---

## Phase 7: URL scraping path

- [ ] **P7.1** Scraper choice and integration (Playwright or Firecrawl): fetch pages, respect robots.txt, limits on page count and time.
- [ ] **P7.2** Extract content structure, images, navigation, colours and fonts from the source site.
- [ ] **P7.3** Claude mapping: scraped content → spec sections (Zod-validated, with repair).
- [ ] **P7.4** Import media into the media library (with licence note "imported from source"), generate missing alt text.
- [ ] **P7.5** Confirm step: user reviews extracted colours and fonts (snapped to tokens and contrast-checked) before generation.
- [ ] **P7.6** Build `redirects[]` from old URLs to new slugs.
- [ ] **P7.7** Store `source.sourceUrl` for re-generation; handle failures (blocked sites, JS-heavy sites, timeouts).
- [ ] **P7.8** SSRF protection on the URL input (block private IPs, internal hosts).

**Done when:** pasting a real URL produces an editable, versioned site with its colours, content and redirects.

---

## Phase 8: Remaining section types

- [ ] **P8.1** Remaining core sections: Features, Pricing, Testimonials, Team, Gallery, FAQ, CTA (each with variants, screenshot and axe tests).
- [ ] **P8.2** Galleries: `galleries[]` with captions; responsive columns (1 → 2 at 480px, more above).
- [ ] **P8.3** Custom sections built from an allowed block set (heading, text, image, button, columns), still tokens-only.
- [ ] **P8.4** Blog: posts with Markdown body and frontmatter fields, post list and post pages, tags/categories, pagination, draft/published status.
- [ ] **P8.5** Blog editor in the CRM (Markdown with preview).
- [ ] **P8.6** Update AI mappings (questionnaire and URL) to use the new section types.

**Done when:** all 12 core sections, galleries, custom sections and the blog render and are editable.

---

## Phase 9: Export package

- [ ] **P9.1** Static site build from the spec using the phase 2 renderer: HTML, CSS, assets, runs on any host.
- [ ] **P9.2** Images folder with all media; rewrite links to relative paths. Videos of source `upload` are copied into the package like images; `url` and `youtube`/`vimeo` videos stay as links (the README says the client must keep them online). Warn on the export screen when the package is large.
- [ ] **P9.3** Include full spec JSON.
- [ ] **P9.4** Blog export: one Markdown file per post with frontmatter, plus a single JSON and CSV for import.
- [ ] **P9.5** Redirect map file(s) (generic plus common host formats, e.g. Netlify `_redirects`, Vercel, `.htaccess`).
- [ ] **P9.6** Forms check: verify every form posts to a third-party endpoint; README explains changing the endpoint.
- [ ] **P9.7** Export README: hosting, domain/DNS move guide, font and media licence notes.
- [ ] **P9.8** Export UI and permissions: admin anytime; client self-serve or requested via admin on plan exit; export audit log.
- [ ] **P9.9** Test: exported zip served by a plain static server has no requests to our domains (automated check).
- [ ] **P9.10** Self-host the fonts in the export (from P2.5): for each `google` family the spec uses, fetch its files at export time, write `@font-face` with relative URLs instead of the Google address, and include the OFL text and copyright notice per family; fonts of source `upload` are copied as they are. The exported site makes no request to Google (covered by P9.9).

**Done when:** an exported zip runs offline on a static server with working forms, images and redirects.

---

## Phase 10: More templates and DESIGN.md support

- [ ] **P10.1** Add 3 to 5 more templates (token bundles + variants + section order), each screenshot-tested.
- [ ] **P10.2** Template picker in questionnaire and editor; switching template keeps content.
- [ ] **P10.3** DESIGN.md parser: extract colours, fonts, spacing and guidelines into `design.tokens` and `design.designMd`, snapped to scales.
- [ ] **P10.4** DESIGN.md validation report: what was applied, what was adjusted (e.g. contrast), what was ignored.
- [ ] **P10.5** Optional custom font upload (licence confirmation required).

**Done when:** a user can pick from several templates or upload a DESIGN.md and get a compliant token set.

---

## Phase 11: Publishing, domains and client text edits

- [ ] **P11.1** Publish/unpublish flow with permission checks; pre-publish gate runs contrast and screenshot checks.
- [ ] **P11.2** Hosting for published sites (decide: ours vs client's; see open questions) and serving by site ID/domain.
- [ ] **P11.3** Custom domains: add domain, DNS instructions, verification, SSL (e.g. Vercel domains API).
- [ ] **P11.4** SEO output: sitemap.xml, robots.txt, canonical URLs, OG images, redirects applied.
- [ ] **P11.5** Client text-edit workflow (opt-in per project): text fields only, edits land as pending changes.
- [ ] **P11.6** Team approval queue for pending client edits: approve → new version, reject → note to client.
- [ ] **P11.7** Status lifecycle in `meta.status`: draft → in review → published.

**Done when:** a site can go live on a custom domain, and opted-in clients can propose text edits that the team approves.

---

## Cross-cutting (run alongside all phases)

- [ ] **X.1** Resolve open questions (brief section 9): client edits plan gating, hosting model, paid plans. (Single vs multi-agency: decided, see tenancy decision at the top.)
- [ ] **X.2** Error monitoring and logging (e.g. Sentry).
- [ ] **X.3** Security review before any public exposure (auth, RLS, SSRF, uploads, AI prompt injection from scraped content).
- [ ] **X.4** Client billing and plans (after X.1 is decided). Billing records hang off the organisation, so a future agency-billing layer can sit above them.
- [ ] **X.5** Keep `CLAUDE.md` commands and conventions up to date.

---

## Deferred: multi-agency (only when a real second agency exists)

None of these require changing existing tables or policies, provided the tenancy decision above is followed.

- [ ] **D.1** Public sign-up and agency (organisation) creation, onboarding.
- [ ] **D.2** Agency billing: plans, seat and site limits (via `organisation_settings` flags and limits).
- [ ] **D.3** Organisation switcher for users who belong to more than one agency.
- [ ] **D.4** White-label branding and custom domain for the CRM and client portal itself.
- [ ] **D.5** Super-admin console across all organisations (support, usage, suspension).
