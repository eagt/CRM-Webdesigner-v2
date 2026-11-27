# src/crm

The agency-facing app around the sites: organisations, projects, clients, roles, review and feedback, publishing, settings, and the repository layer over Supabase.

**Principle:** access control is enforced with Supabase row-level security, not only in the UI. Every tenant-owned query carries the organisation.

**Belongs here:** server-side data access, permissions helpers, and CRM screens.

**Must not:** be imported by `spec`, `sections`, `renderer`, `export` or `ai` (enforced by lint), because those must keep working without our servers or must not know about them. Validate everything read from or written to the database with the `spec` schemas.

## Tables (P1.5)

`organisations`, `projects`, `sites` and `site_versions` (migration `20261126133826_core_tables.sql`). What the repository layer (P1.6) must know:

- Only `service_role` can reach them today. `anon` and `authenticated` have no privileges and there are no policies until P5.3.
- `site_versions` is immutable and `ON DELETE RESTRICT` runs everywhere: never plan an update or a delete of a version, a site or a project with history.
- A site's current version is its highest `version`. Save by inserting `max(version) + 1`; `23505` means a concurrent save won. `site-repository.ts` (below) does this; do not write these tables from anywhere else.
- The database checks that `spec` is an object with a numeric `schemaVersion`, that `spec.meta.version` equals the row's `version`, and that the JSON is at most 2 MiB. Everything else is validated in the repository: `migrateSpec` on read, `siteSpecSchema` on write.
- Every tenant-owned row carries `organisation_id`, and a child row's organisation must equal its parent's.

## Organisation settings (P1.5a)

`organisation_settings` (migration `20261126140400_organisation_settings.sql`): one row per organisation with the agency name clients see, the logo path, the email sender, a support email, `features` and `limits`. Nothing agency-specific is hard-coded in the app; read it from here.

- `organisation-settings.ts`: the Zod schema (`organisationSettingsSchema`, strict), the defaults (`DEFAULT_FEATURES`, `DEFAULT_LIMITS`), and `resolveOrganisationSettings(organisation, row)`, which fills missing keys from the defaults and validates the result. It does not touch the database, so the admin UI (P5.6) can use the schema in the browser.
- `organisation-settings-repository.ts`: `getOrganisationSettings(db, organisationId)`. A missing row gives the defaults, with the organisation's own name as the agency name. It throws `OrganisationSettingsError` with `code` `not_found`, `query_failed` or `invalid`. Pass a server-side client: today only `service_role` can read the table.
- **Adding a flag or a limit:** add the key to `featuresSchema` or `limitsSchema` and to the defaults in code, and change the SQL column default in a new migration (a test compares the two). Rows already stored take the default in code, so no data migration is needed. The database checks the structure, never the key names; the schema is the only place that knows them.
- Where the database and the schema differ, the schema is the stricter, so a valid object never fails on write. Keep it so.
- `logo_path` is a storage path under `org/<organisation_id>/`, never a URL. The upload and the storage policies are P4.4.
- Not granted yet: no `anon` or `authenticated` privileges, no policies (P5.3). No writes exist yet (P5.6).

## Sites and versions (P1.6)

The repository over `sites` and `site_versions`. Nothing else reads or writes those tables.

- `sites.ts`: the types (`Site`, `SiteVersion`, `SiteVersionSummary`), `SiteRepositoryError`, and the pure rules (`stampRevision`, `parseForWrite`, `readStoredSpec`, `fromDbError`). No database access, so it is unit-tested alone.
- `site-repository.ts`: every function takes a `SupabaseClient<Database>` and an object of named arguments, and always an `organisationId`. A site of another organisation is `not_found`, never returned. Pass a server-side `service_role` client (nothing else can reach the tables until P5.3) and never expose it to the browser.
  - `createSite({ organisationId, projectId, spec, authorId, changeSummary? })`: calls the database function `create_site` (migration `20261126154500_create_site_function.sql`), which inserts the site and its version 1 in one transaction. The site id is generated here and written into `spec.meta.id`. Returns the `Site`.
  - `getSite({ organisationId, siteId })`: the site and its current (highest) version, spec migrated and validated.
  - `getVersion({ organisationId, siteId, version })`: one version, same checks.
  - `listVersions({ organisationId, siteId, limit? })`: the history, **newest first**, without specs. Default 100, at most 1000 (`DEFAULT_VERSION_LIST_LIMIT`, `MAX_VERSION_LIST_LIMIT`). The history panel (P4.8) adds paging if it needs it.
  - `saveSite({ organisationId, siteId, baseVersion, spec, authorId, changeSummary? })`: inserts version `baseVersion + 1`.
  - `restoreVersion({ organisationId, siteId, version, authorId, changeSummary? })`: inserts a copy of an old version as `current + 1` (summary `Restored version N` unless given).
- **The repository owns the revision fields.** On every write it sets `meta.version` (the row's version, which the database also checks), `meta.updatedAt` and `meta.updatedBy` (the author), and on create `meta.id` (the new site id). Whatever the caller put there is replaced. On save and restore `meta.id` must already be the site's own, otherwise `invalid`: a spec cannot be saved into the wrong site.
- **Reads go through `migrateSpec`, writes through `siteSpecSchema`.** Never `parse` a stored spec directly. A stored version that is newer than the code or does not match the schema is `unreadable` (with `migrationCode`), not a crash: show "this version cannot be opened". It does not hide the rest of the history: `listVersions` never reads specs, and restoring a good version still works.
- **Optimistic concurrency.** `baseVersion` is the `current.version` the editor loaded. If the site is at another version, `saveSite` throws `conflict` (with `baseVersion` and `currentVersion`) and writes nothing; if two saves race from the same base, the unique `(site_id, version)` lets one in and the other gets `conflict` (database error `23505`). So a number is never skipped and a stale editor never overwrites newer work. The conflict screen is P4.10; here it is only the typed error. `restoreVersion` takes no base: it restores onto whatever is current (nothing is lost, the older work stays in the history), and a race with a save is a `conflict` too.
- **Append-only.** No function updates or deletes a row. The database refuses it as well (immutability trigger, no privilege).
- **Errors** are all `SiteRepositoryError`, with `code` `not_found`, `conflict`, `invalid` (`issues` says where), `unreadable` or `query_failed` (`cause` holds the database error). A foreign-key error (`23503`) is `not_found` (project, site or author missing in this organisation), a check error (`23514`, for example a spec over 2 MiB) is `invalid`.
- **`create_site` is executable by `service_role` only** (revoked from PUBLIC, `anon` and `authenticated`, then granted explicitly). It is `security invoker` with an empty `search_path`, so it has no more rights than its caller. Signed-in users reach sites through P5.3's policies, never through this function.
- **Author:** `authorId` must be an `auth.users` id (the table has a foreign key). Nothing here knows who is signed in; the caller (a route or server action) authenticates and passes the id.
- **Not here:** projects (no `createProject` yet; the CRM screens add it), the version diff (`diffSpecs` in `src/spec`, P1.7: call `getVersion` twice and diff the two specs), the editor's conflict UI (P4.10), memberships, policies and client delete rules (P5.2 to P5.4), and a client factory (the first route that needs one creates it).

## Questionnaire (P3.1)

`questionnaire/` is the UI of the questionnaire path: six steps (business, services, audience, tone, pages, brand style) and a review, at the route `/questionnaire`. The shape of the answers and the rule for each step live in `src/spec/questionnaire.ts`, not here, so `src/ai` can read them.

- `strings.ts`: every word the questionnaire shows (labels, hints, error messages, colour and font feedback, review labels). Add or change text here only.
- `draft.ts`: the form's state as strings (`QuestionnaireDraft`), `validateStep` and `draftToAnswers` (convert, then let the schema judge; issues become one message per field), `answersToDraft` to edit saved answers.
- `feedback.ts`: the brand colour's contrast result (from `generatePalette`, `checkContrast`, `adjustColors`) and the named-font message (from `resolveFontChoice`). Pure.
- `fields.tsx`, `steps.tsx`, `Questionnaire.tsx`, `QuestionnaireScreen.tsx`, `questionnaire.module.css`: the components. Each step is checked when the person moves on; Back never blocks; a failed check focuses an error summary that links to the fields; a move focuses the step heading.
- Styling uses only the CRM tokens `--crm-*` (`src/app/(app)/globals.css`), which are separate from a site's tokens. The P2.6 check covers `src/sections` only, so this is by convention and by the axe and screenshot tests.
- The answers leave through `onComplete`, and `QuestionnaireScreen` hands them to the generation flow (below). `Questionnaire` itself stores nothing and calls nothing. No draft is kept in the browser.
- The logo is a web address; uploading arrives with the media library (P4.4).

## Questionnaire answers in the spec (P3.2)

`questionnaire-repository.ts` stores the questionnaire's answers where the spec keeps them, `source.questionnaireAnswers`, so they are versioned with the site and kept for re-generation. There is no table of its own. It sits on `site-repository.ts`, which stays the only code that writes the tables.

- `createSiteFromAnswers(db, { organisationId, projectId, authorId, answers, now? })`: validates the answers (`invalid` with `issues` inside the answers, nothing written), builds the starter spec (`starterSpec` in `@/spec`: pages with no sections yet, the default template's tokens under the brand, `design.template` its id) and calls `createSite` (summary "Created from the questionnaire").
- `saveQuestionnaireAnswers(db, { organisationId, siteId, baseVersion, authorId, answers })`: the next version with new answers; only `source` changes. `invalid` for a site that came from a URL, `conflict` if `baseVersion` is not current (as `saveSite`).
- `getQuestionnaireAnswers(db, { organisationId, siteId })`: `{ answers, version }`; `answers` is `null` for a URL site or legacy answers (saved before they had a shape): ask the person again.
- The generation flow (P3.6, below) calls `createSiteFromAnswers`, behind the auth seam. `saveQuestionnaireAnswers` has no caller yet: editing the answers of a stored site needs a screen that loads them (the editor, P4, or the project screens, P5).

## Generation flow (P3.6)

`generation/` is what happens after the questionnaire: the answers are saved, the AI writes the text, and the person can write one section or the whole site again. It is the only caller of `src/ai`.

- `types.ts` (browser-safe): the request (`generationRequestSchema`: `create` with the answers, `all`, `section`, each strict; the organisation, project and author are never in it), the outcome (`ok` with the site, warnings and token usage; or `ok: false` with a `FailureCode`, the saved site if there is one, and the tokens spent) and `SiteView` (version and the sections the AI can write, for the screen).
- `run.ts` (server): `runGeneration({ actor, ai }, request)` returns an outcome and never throws. Order: valid request, signed in, AI set up, site exists, at the version the person saw (`conflict`, before any billed call), has answers; then the AI call; then a save with the same `baseVersion` (a race lost after the call is a `conflict`, nothing is overwritten and the tokens are reported).
  - `create` saves the answers first as **version 1** (`createSiteFromAnswers`), then writes the text as **version 2**. A failed AI call keeps version 1, so nothing typed is lost and a retry is "write the whole site again" on that site, never a second one (`retryRequest`).
  - `all` replaces pages, navigation and the SEO description from the stored answers and the site's template (`findTemplate(design.template) ?? DEFAULT_TEMPLATE`). Tokens, `design.template`, source, media library, forms, redirects, blog and the rest of `meta` stay as stored. Text and sections made by hand are replaced; the version before is in the history.
  - `section` merges the new text into that one section (`applySectionContent`): id, variant, media and visibility stay.
  - A failure writes nothing, except that a failed `create` keeps version 1.
- `outcome.ts`: `siteView`, and `outcomeFor(error, context)`: every error becomes a code. Only the code, the saved site and the token count reach the browser: never a message, a cause, an issue list, a stack or anything from the API.
- `actor.ts`: **the seam for auth (P5).** `resolveGenerationActor()` returns the signed-in person with their organisation, project, author and server database client, or `null`. It returns `null` for everyone today, on purpose: nobody can be trusted yet, and a server action must not write with a service key on a stranger's say-so. So the real app answers "Sign-in is not set up yet" (tested end to end); everything else is tested with an actor passed in. P5 replaces this one function (session, membership, client); nothing else changes.
- `actions.ts`: the server action `generateSiteAction(request)`: actor, `claudeClientFromEnv()`, `runGeneration`. The page passes it to `QuestionnaireScreen` as a prop, so the screen imports nothing server-side.
- `state.ts`: the screen's state as a pure reducer (`idle`, `working`, `error`, `done`): one request at a time, only the answer to the current request is accepted, a failed rewrite keeps the site, `retryRequest` says what "Try again" sends (nothing for a conflict, which needs a look at the newer version first).
- `GenerationFlow.tsx`, `generation.module.css`: the screen. Focus moves to the heading of each new panel; the wait has a status line that says so when it is slow (`LONG_WAIT_MS`); writing the whole site again asks first; the section buttons are named "Write again: ...". CRM tokens only.
- `strings.ts`: every word of the screen, one plain explanation per failure code, and the change summaries written into the history. The plan's warnings come from `src/ai` already as plain sentences and are shown as they are.
- A preview of each state with fixed data is at `/dev/generation/<state>` (`src/app/(app)/dev/generation`), for the screenshot and browser tests. It talks to no server.
- **Not here:** cost and rate limits and the usage log (P3.7; `usage` is on every outcome for it), spam protection (P3.8), editing the answers of a stored site, a link to the preview of the saved site (P3.9, the editor).
