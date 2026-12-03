# src/crm

The agency-facing app around the sites: organisations, projects, clients, roles, review and feedback, publishing, settings, and the repository layer over Supabase.

**Principle:** access control is enforced with Supabase row-level security, not only in the UI. Every tenant-owned query carries the organisation.

**Belongs here:** server-side data access, permissions helpers, and CRM screens.

**Must not:** be imported by `spec`, `sections`, `renderer`, `export` or `ai` (enforced by lint), because those must keep working without our servers or must not know about them. Validate everything read from or written to the database with the `spec` schemas.

## Tables (P1.5)

`organisations`, `projects`, `sites` and `site_versions` (migration `20261126133826_core_tables.sql`). `ai_usage` (P3.7) follows the same rules; see "AI limits and the usage log". What the repository layer (P1.6) must know:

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
- The generation flow (P3.6, below) calls `createSiteFromAnswers`, behind the auth seam. `saveQuestionnaireAnswers` is called by the edit-answers screen (P4.11, below).

## Generation flow (P3.6)

`generation/` is what happens after the questionnaire: the answers are saved, the AI writes the text, and the person can write one section or the whole site again. It is the only caller of `src/ai`.

- **Save first, write second (P3.15).** Finishing the questionnaire sends a `save` request: the answers become a site (version 1) with no AI, no limit and no key needed. Writing the text is a separate `write` request on that site (version 2). `ContinueSite` and `/sites/<id>/continue` bring a person back to the same panel from the project page; "Edit Answers" on a saved site goes to the edit-answers screen, so a site is never saved twice.

- `types.ts` (browser-safe): the request (`generationRequestSchema`: `create` with the answers, `all`, `section`, each strict; the organisation, project and author are never in it), the outcome (`ok` with the site, warnings and token usage; or `ok: false` with a `FailureCode`, the saved site if there is one, and the tokens spent) and `SiteView` (version and the sections the AI can write, for the screen).
- `run.ts` (server): `runGeneration({ actor, ai }, request)` returns an outcome and never throws. Order: valid request, signed in, AI set up, site exists, at the version the person saw (`conflict`, before any billed call), has answers; then the AI call; then a save with the same `baseVersion` (a race lost after the call is a `conflict`, nothing is overwritten and the tokens are reported).
  - `create` saves the answers first as **version 1** (`createSiteFromAnswers`), then writes the text as **version 2**. A failed AI call keeps version 1, so nothing typed is lost and a retry is "write the whole site again" on that site, never a second one (`retryRequest`).
  - `all` replaces pages, navigation and the SEO description from the stored answers and the site's template (`findTemplate(design.template) ?? DEFAULT_TEMPLATE`). Tokens, `design.template`, source, media library, forms, redirects, blog and the rest of `meta` stay as stored. Text and sections made by hand are replaced; the version before is in the history.
  - `section` merges the new text into that one section (`applySectionContent`): id, variant, media and visibility stay.
  - A failure writes nothing, except that a failed `create` keeps version 1.
- `outcome.ts`: `siteView`, and `outcomeFor(error, context)`: every error becomes a code. Only the code, the saved site and the token count reach the browser: never a message, a cause, an issue list, a stack or anything from the API.
- `actor.ts`: **the seam for auth.** `resolveGenerationActor()` returns the signed-in person with their organisation, project, author and server database client, or `null`; since P5.1 it is `auth/resolve-actor.ts` (session, then membership, then the organisation's oldest project; see "Sign-in and invitations (P5.1)"). Everything else is tested with an actor passed in. **A public, shared or anonymous actor must never be added** (P3.8): the P3.7 limits are per organisation and per site, so one anonymous caller would use up the whole organisation's allowance. The questionnaire is filled in signed in only: by the agency, by a client with an account, or by a client the agency invited to that same account (P5.9). The refusal is held by `tests/crm/generation-no-anonymous.test.ts`, which mocks every module that reads, writes or calls and asserts none was touched. The end-to-end specs sign in like anyone else (`docs/testing.md`); there is no test-only actor.
- `actions.ts`: the server action `generateSiteAction(request)`: actor, `claudeClientFromEnv()`, `runGeneration`. The page passes it to `QuestionnaireScreen` as a prop, so the screen imports nothing server-side.
- `state.ts`: the screen's state as a pure reducer (`idle`, `working`, `error`, `done`): one request at a time, only the answer to the current request is accepted, a failed rewrite keeps the site, `retryRequest` says what "Try again" sends (nothing for a conflict, which needs a look at the newer version first).
- `GenerationFlow.tsx`, `generation.module.css`: the screen. Focus moves to the heading of each new panel; the wait has a status line that says so when it is slow (`LONG_WAIT_MS`); writing the whole site again asks first; the section buttons are named "Write again: ...". CRM tokens only.
- `strings.ts`: every word of the screen, one plain explanation per failure code, and the change summaries written into the history. The plan's warnings come from `src/ai` already as plain sentences and are shown as they are.
- A preview of each state with fixed data is at `/dev/generation/<state>` (`src/app/(app)/dev/generation`), for the screenshot and browser tests. It talks to no server. It, and the `/dev/site` fixtures, are served only with `ENABLE_DEV_PREVIEWS=true` (`src/app/dev-previews.ts`, `src/proxy.ts`); otherwise they are a 404 and a build prerenders none of them (P3.8; `docs/testing.md`).
- **Limits and the usage log (P3.7)** (below, "AI limits and the usage log"). `run.ts` wraps every spending path in `metered`; a limit ends the request with `limit_month`, `limit_day`, `limit_site` or `busy` before anything is created, called or saved. A first write checks its limit BEFORE the answers are saved, so a person over a limit keeps the answers on the page and no empty site is left behind; "Try again" is not offered for a limit (`RETRYABLE`), only for `busy`.
- **Not here:** spam protection (none is needed: there is no anonymous form, P3.8; Turnstile is on the sign-in form, P5.11), the sign-in and the real actor (P5.1), the questionnaire invitation (P5.9), editing the answers of a stored site (P4.11), a link from the saved site to the editor (P4.1 built the shell in `src/editor`; until sign-in exists, `/dev/editor/stored/<site id>` shows it on a stored site and `/dev/stored/<site id>` renders the site alone, both for the e2e tests only, with the previews and the test actor both on).

## AI limits and the usage log (P3.7)

`ai-limits.ts` (pure) and `ai-usage-repository.ts` over the table `ai_usage` and two SQL functions (migration `20261127090000_ai_usage.sql`). Nothing else reads or writes that table. The AI itself (`src/ai`) knows nothing of this: the generation flow calls it.

- **The limits** are the organisation's own, in `organisation_settings.limits`, read on every request (`getOrganisationSettings`), with defaults in code and in the SQL column default (a test compares them): `aiRequestsPerDay` (100; requests by the whole organisation in the UTC day), `aiTokensPerMonth` (500,000; tokens in the UTC month, the real cost limit because the API is billed per token) and `aiSiteRequestsPerHour` (10; one site, a rolling 60 minutes). 0 turns the AI off for that organisation. Every limit is capped at 1,000,000 by the database. Plus one rule that is not a number: one request at a time per site (`busy`). **A limit is reached when usage is AT it:** the 100th request of a day is allowed, the 101st is not; a request that starts under the token limit may finish a little over it (by its own size), the next one is refused. When several apply, the one that lasts longest is reported (month, day, hour, busy).
- **What counts as a request:** one generation request (a whole site or one section) that reached the AI, however it ended. A request refused or failed before any call is not counted (`calls = 0`). A request that is still running counts, and counts its tokens at an estimate (`RESERVED_TOKENS`) until it reports the real numbers. One that never reports (the server died) keeps counting its estimate for good, and stops blocking its site after ten minutes (`IN_FLIGHT_MS`).
- **`reserveAiCall(db, input)`** (before the AI is called): reads the totals; if a limit is already reached it returns the reason and writes nothing (so pressing "try again" against a limit does not grow the table); otherwise it inserts its own row, reads again with that row on the books, and cancels its own row if a limit was passed in between. Each request commits its own row before it looks for the others', so **two requests that start together can never both pass**. They can both be refused (each saw the other); nothing stays counted and the person tries again. **`finishAiCall(db, { id, usage, siteId? })`** (after, whatever happened): the real tokens and calls, including a failed call's (billed too). A row is finished once; a trigger refuses any other change, and `service_role` has no delete. A first write learns its site after the row is made, so `siteId` is given at the finish.
- **Windows** come from the server's clock (`usageWindows`), which also stamps the rows. Days and months are UTC, so they do not move with a server's time zone, and a request counts if it started at or after the window start. Nothing bounds a window above, on purpose: a row stamped a moment ahead by another server's clock still counts.
- **`getUsageTotals(db, { organisationId, from, to })`**: requests, calls, input and output tokens, and requests that never reported, for the organisation and per project, over `[from, to)`. For the team's cost view (a later screen); it reads at most 1,000 projects (the API's row cap).
- **What is stored:** ids, the kind (`create`, `all` or `section`), times and counts. Never a prompt, an answer or generated text, and a test checks the table has no text column but `kind`.
- **Not here:** a usage screen, money (the price per token is not known here, so the limits count tokens), the RLS policies (P5.3), and the screen to choose a provider (P5.6).

## AI provider settings (P3.7a, hardened in P3.7b)

Which AI service an organisation uses: Claude, or any OpenAI-compatible service (OpenRouter, Groq, a local Ollama, and similar). Table `ai_provider_settings` (one row per organisation, or none; migrations `20261127120000_ai_provider_settings.sql` and `20261127150000_ai_provider_key_hardening.sql`).

- `../secret-box.ts`: `encryptSecret` and `decryptSecret` (AES-256-GCM, a random 12-byte IV, a full 16-byte tag whose length is enforced; stored as `v2:<key id>:<iv>:<tag>:<ciphertext>`). The secret is `AI_KEY_ENCRYPTION_SECRET` (32 random bytes, base64). The caller's `context` and the header are authenticated data. Errors (`not_configured`, `unknown_secret`, `cannot_decrypt`) never contain the key or the secret. `needsReencryption` and `reencryptSecret` are for rotation.
- `../ai-provider-settings-repository.ts`:
  - `getAiProviderSettings`: the choice, `hasKey` (the generated column `has_key`) and, for a key of 16 characters or more, its last four characters. It never reads the ciphertext: only `resolveAiClient`, a save that keeps the key, and rotation select `encrypted_key`.
  - `saveAiProviderSettings`: validates with `providerConfigSchema` and `apiKeySchema` (8 to 500 printable ASCII characters), encrypts the key. `apiKey` undefined keeps it, `null` removes it, a string replaces it.
  - `clearAiProviderSettings`: back to the environment's Claude key.
  - `resolveAiClient`: what generation calls. The stored choice with the key decrypted for the call, or `ANTHROPIC_API_KEY` when there is no choice; `null` means "AI is not set up". A stored choice that cannot be used never falls back to the environment's key.
  - `reencryptAiProviderKeys`: rotation (below).
- **A key never follows a change of service.** The stored key is bound to the organisation, the kind and the address (`keyContext`). A save that changes the kind or the address without a new key is refused (`key_required`), and a change made straight in the database makes the key undecryptable, so it is never sent to the new address. Changing only the model keeps the key.
- **A service on this machine** (`localhost`, `127.0.0.0/8`, `[::1]`, `*.localhost`) is saved and called only when the server sets `AI_ALLOW_LOCAL_SERVICE=true`. Leave it off on a hosted server.
- **The table stays `service_role` only, for good.** P5.3 adds no policy for it; the admin screen (P5.6) checks the person in its server action and calls this repository. A policy would let a browser read the ciphertext or change the address directly.
- **Rotating the encryption secret:** set the new secret as `AI_KEY_ENCRYPTION_SECRET` and the old one as `AI_KEY_ENCRYPTION_SECRET_PREVIOUS` (both decrypt; only the new one encrypts). Run `reencryptAiProviderKeys(db)` once with a `service_role` client from a reviewed one-off on the server. It returns `{ checked, reencrypted, failed }` (organisation ids, never keys) and writes a row only if its ciphertext is unchanged. When `failed` is empty and a second run re-encrypts nothing, empty the previous secret. A lost secret cannot be recovered: those organisations enter their key again.
- **Not here:** the settings screen (P5.6), a list of tested models, a DNS check of the address at call time (X.3).

## Media library storage (P4.4)

`src/crm/media/`: `paths.ts` (names are `org/<organisation_id>/<unique>/<stem>[-<w>w].<ext>`; the extension comes from the checked type; `orgOfPath` is the app's copy of the database rule), `limits.ts` (accepted types, the per-file limit = lower of `maxUploadMb` and 50 MB, the 1 GB warning), `uploads.ts` (server only: `prepareUploads` validates, checks the organisation's storage and returns one-use signed addresses; `orgStorageUsage`), `send.ts` (the browser's PUT), `actions.ts` (the server action, organisation from the actor seam). The migration adds the public-read `media` bucket, storage policies by path prefix (admin and team write, any member reads, a client never writes or deletes), a minimal `memberships` table (P5.2 extends it) and `has_org_role`.

## Importing a scraped site's pictures (P7.4)

`media/import.ts`: `importScrapedMedia(options)` takes the spec, pictures and logo of `mapScrapedSite` (P7.3) and, for each slot (logo, hero and about visuals), tries the source's pictures in order (at most 3 a slot, 45 s in all): `fetchPicture` from `src/scrape` (its limits), `checkUpload` with the organisation's file limit, the free 1 GB, a name from `buildMediaPath`, a write that never overwrites. Then the alt text (the source's, the site's name for the logo, else `generateAltText` from `src/ai`; the section's heading and a warning when the AI is not set up or fails) and `attachImportedMedia`. It returns the new spec, what was imported (with `altFrom`), what was skipped and why, the token usage and warnings; it saves nothing.

- **Storage seam:** `MediaStore` (`used`, `put`, `remove`, `publicUrl`). `supabaseMediaStore(db, organisationId, apiUrl)` writes and removes in the `media` bucket with the client it is given and refuses a path outside the organisation. Give it a signed-in person's client and the storage policies decide (admin and team write and remove; a client, another organisation and nobody signed in cannot: `tests/integration/media-import.test.ts`).
- **Files of a failed import (P7.7):** the result lists every file written (`stored`). If the import throws part-way, it removes what it wrote, then throws. If the caller's save fails, it calls `discardImportedMedia(store, result.stored)`, which never throws and lists what it could not remove (`left`, for the log). So no file stays that no saved spec points at, unless storage itself fails.
- **Not yet called:** no route or screen uses it until P7.8 (address checks). The caller reads the organisation's `maxUploadMb` (`uploadLimitBytes`), passes `fetch` and the AI client, meters the usage (P3.7) and saves the spec.

## Site import: confirm colours and fonts (P7.5)

`site-import/StyleConfirm.tsx`: the step between reading a site and generating it. It takes what the scraper counted (`site`: `SiteExtract`'s `colours` and `fonts`) and the template, shows `suggestScrapedStyle`'s suggestion and lets the person change it: the brand colour (the source's chromatic colours, the template's colours, or another code), the palette that will be stored (`scrapedStyleTokens`: generated, contrast-checked, with a note when the brand colour was moved), and the heading and body fonts (listed families only, each with a note on where the suggestion came from). "Accept and Generate" calls `onAccept` with a choice that passes `scrapedStyleChoiceSchema`; "Reset to Suggestions" goes back. Words in `site-import/strings.ts`; styles use the CRM tokens only.

- **Not yet reachable:** a pure component with no server call. Until P7.8 opens the import route it is shown only at `/dev/site-import/<state>` (fixed data, `ENABLE_DEV_PREVIEWS=true`). P7.8 passes the extract and runs `mapScrapedSite({ style })`, which checks the choice again.
- Tests: `tests/crm/style-confirm.test.tsx` (with axe), `screenshots/site-import.spec.ts`.

## Site import: failures and notes (P7.7)

`site-import/report.ts`: what the person is told about an import. Pure; the words are in `site-import/strings.ts` (`FAILURE`, `NOTES`).

- `importFailure(error)` / `importFailureCode(error)`: any error an import step throws, as one of `IMPORT_FAILURE_CODES` with a title and a body that say what happened and what to do. Per `ScrapeError` kind (`invalid-url`, `blocked`, `not-html`, `too-large`, `timeout`, `network`, `needs-javascript`), an HTTP error by what it means (`not_found` 404/410, `refused` 401/403, `rate_limited` 429, `server_error` 5xx, else `http_error`), `ScrapeMappingError` (`no_text`, `invalid_url`), `AiGenerationError` (`ai_failed`), anything else `unknown`.
- `crawlNotes(crawl, { timeBudgetMs? })`: the parts of a site not read: the page or time limit (`stoppedBy`), the pages robots.txt kept out, the pages that timed out, the pages that failed (paths, at most five, then "and N more"). Empty when the whole site was read.
- `textNotes(check)`: from `checkSiteText` (`src/scrape`): the pages that seem to be written by JavaScript on a site that had text elsewhere, and a site with very little text. A site that needs JavaScript is a failure, not a note.
- **The order P7.8 runs:** `importAddress` → `crawlSite` → `extractSite` → `checkSiteText` + `requireReadableText` (before any AI call) → the confirm step → `mapScrapedSite` → `importScrapedMedia` → save; any throw goes through `importFailure`; a failed save calls `discardImportedMedia`. The notes are shown beside the plan's and the media import's warnings.
- Tests: `tests/crm/site-import-report.test.ts`.

## Edit the answers of a stored site (P4.11)

`edit-answers.ts` reads and saves a stored site's questionnaire answers (plain functions over the actor; outcomes, never throws) and `edit-answers-action.ts` are the server actions. `edit-answers/EditAnswersScreen.tsx` reuses `Questionnaire`, saves through an `AnswersHost`, then shows the generation flow so the team can write a section or the whole site again. Saving never calls the AI; the rewrite is the generation flow's own request.

## Sign-in and invitations (P5.1)

`src/crm/auth/`. Email and password, Supabase Auth, accounts only by invitation.

- **Why a password, and why a link the administrator passes on.** Free for us: Auth includes 50,000 monthly active users on the Free plan (https://supabase.com/pricing, read 2026-11-28). Magic links, password reset, invitation emails and sign-up confirmation all need an email provider: Supabase's built-in email service only sends to the project team's own members, at 2 messages an hour, and is for testing (https://supabase.com/docs/guides/auth/auth-smtp), and a real one is an SMTP account (a free tier exists, but nothing is created without the owner agreeing). A password needs no email to sign in, and an invitation is a one-use link the administrator copies and sends themselves, so P5.1 needs no email provider and no new account. When transactional email is set up, invitations and password reset can be sent from the same functions.
- `env.ts`, `session.ts`, `service-client.ts`: the address and keys, read when the code runs (never inlined at build time); the per-request client that acts as the person (`@supabase/ssr`, cookies); `getSignedInUser()` asks the Auth server (`getUser`), it never trusts the cookie; the server's own `service_role` client. **`createSessionClient` awaits `connection()` before anything else**: a build with no Supabase settings (CI) would otherwise prerender "nobody is signed in" and bake a sign-in redirect into the static shell of every signed-in screen.
- `membership.ts`, `resolve-actor.ts`: `findMembership` (the oldest membership of the person; P5.2 chooses properly and defines what a role may do) and `findDefaultProject` (the organisation's oldest project; there is no project picker or project creation screen yet). `actorFor` is `null` for a person with no membership or an organisation with no project, and the callers then say "You are not signed in" and do nothing.
- `invite.ts`: `createInvite(db, inviter, request)`: only an `admin` of an organisation, only into their own (from `memberships`, never from the request), validated with Zod. It makes the account and a one-use link with `auth.admin.generateLink({ type: "invite" })` (no email is sent) and the membership, together: a membership that cannot be written removes the account just made. An address with an account is "exists", and nothing changes. An invitation still waiting gets a **new link that replaces the old one** and keeps its role (a lost link). The link is `/auth/accept?token_hash=…&type=invite`; the page builds the full address from its own origin, so no host header is trusted. It lasts 24 hours (`otp_expiry` in `supabase/config.toml`; the hosted setting must match) and works once.
- `actions.ts` (server actions): `signInAction` (one message for a wrong email and a wrong password; `next` goes through `safe-next.ts`, which only follows a path on this site), `signOutAction` (this browser), `setPasswordAction` (10 to 72 characters, `password-rules.ts`; used by the invitation and by "Change your password"), `inviteAction`.
- Screens: `SignInForm`, `SetPasswordForm`, `InviteForm` (client components, each with its action as a prop for tests), `SignedInGate` (redirects a visitor; no chrome, for the editor) and `SignedInShell` (redirects a visitor, and draws the account header with Sign out). Routes: `/sign-in`, `/auth/accept` (route handler: `verifyOtp` with type `invite` only, then `/auth/set-password`; a bad link goes to `/sign-in?error=invite`, whose notice comes from a fixed list), `/auth/set-password`, `/account`, `/invite`, `/questionnaire`, `/sites/<id>/editor`, `/sites/<id>/answers`.
- **Three lines of defence.** `src/proxy.ts` renews an expiring session (a page cannot write cookies) and sends a visitor to `/sign-in?next=…`; the layouts check again (`SignedInGate`, `SignedInShell`); every server action asks `resolveGenerationActor()` and refuses without an actor. A server action is found by its id, not by the address it is posted to, which is why the last one matters most.
- **Sign-up is closed.** `[auth] enable_signup = false` in `supabase/config.toml` (keep `[auth.email] enable_signup = true`: false turns the whole email provider off). **The hosted project needs the same settings in the dashboard** (Authentication, Sign In / Providers: "Allow new users to sign up" off; minimum password length 10; email OTP expiry 86400), and the site URL and redirect URLs for the deployed address. Not done from here: the hosted project is the owner's.
- **The first administrator and the first project** have no screen yet (P5.6 admin UI). Until then: create the organisation and project and the first account in the dashboard or with SQL, then `insert into public.memberships (organisation_id, user_id, role) values (…, …, 'admin')`. Everyone after that is invited from `/invite`.
- **Not here:** what a role may do, project assignment, grants (P5.2), RLS policies for `authenticated` (P5.3; the actor still reads and writes with `service_role`, after the person has been identified and their organisation found), the admin screens (P5.6), the client questionnaire link (P5.9), invitation or reset email.

## Turnstile on the sign-in form (P5.11)

- `TurnstileField.tsx` is a client component that loads Cloudflare's script, renders the widget with the site key and puts the one-use token in a hidden field `captchaToken`. `SignInForm` shows it only when `captchaSiteKey` is passed; `src/app/(app)/sign-in/page.tsx` passes `turnstileSiteKey()` (`TURNSTILE_SITE_KEY`, read when the code runs).
- `signInAction` sends the token to Supabase Auth as `options.captchaToken`. **Supabase verifies it** (the hosted project's CAPTCHA setting holds the secret key), so this app never sees the secret key and calls no `siteverify` itself. A bad token comes back as `captcha_failed`. With a site key set and no token the action refuses without calling Supabase.
- Only the sign-in form is covered: it is the one anonymous Auth form. Accepting an invitation, setting a password and inviting happen with a session or through the server's own key, and there is no sign-up, magic link or password reset.
- Order on the hosted project: set `TURNSTILE_SITE_KEY` and deploy first, then switch the CAPTCHA setting on. With the setting on and no widget, every sign-in is refused.
- Not verified here: a real sign-in against Supabase with CAPTCHA on (the local stack has none; the previews and screenshots run without a site key, so nothing reaches Cloudflare). Checked by hand on the hosted project after the owner turns it on.

## Client portal (P6.1)

`src/crm/portal/`. What a person sees of a project, read only: `/projects` (the list) and `/projects/<id>` (the site and its versions).

- `viewer.ts`: `resolveViewer()` is the signed-in person with their organisation and role, from `memberships`. It needs no project (unlike the generation actor).
- `projects.ts`: `listViewableProjects`, `mayViewProject` (a live project of the viewer's own organisation, and an administrator or assigned) and `loadProjectView` (outcomes, never throws). A project the person may not see is `not_found`. **Later tasks that act on a project (comments, notes, review) must call `mayViewProject` first**, so every Phase 6 write has one definition of "may see".
- `preview-document.tsx`, `PortalPreview.tsx`, `SitePreview.tsx`: the page drawn by the real renderer in a frame with `sandbox="allow-same-origin"`; hidden sections are left out (the editor's preview shows them, this one does not). The section CSS is read on the server (`readSectionCss`) and passed down.
- `ProjectList.tsx`, `ProjectScreen.tsx`: presentational; `ProjectScreen` takes `children` for the screens later tasks add. `strings.ts` holds every word. Dev preview: `/dev/portal/<state>` (`preview-states.ts`).

## Review comments (P6.2)

`src/crm/review/`. Comments on a site, from everyone who may see its project.

- Table `review_comments` (migration `20261130090000_review_comments.sql`). A comment names its site, the **version** looked at (foreign key), optionally a section id (inside the JSON, so checked by `addComment` against that version's spec, never a key), the page (taken from the spec) and a point (0 to 1 of the section). A reply has only a body and a root parent. **Append-only:** no DELETE privilege for anyone, a trigger refuses delete, truncate and any change but the two resolve columns even for `service_role` and the owner. Test cleanup disables that trigger inside one transaction (`site-fixtures.ts`, `e2e-stack.ts`).
- `comments.ts`: `addComment`, `replyToComment`, `setCommentResolved`, `listCommentThreads` over a `Viewer`; each starts with `mayViewProject`. `actions.ts`: the server actions (each refuses without a signed-in person).
- `CommentsPanel.tsx` / `SiteReview.tsx`: the form and threads, sharing the chosen section with the preview (`PortalPreview` draws the outline and the numbered pins). Dev preview: `/dev/portal/review`.

## Project notes (P6.3)

Table `project_notes` (migration `20261130100000_project_notes.sql`): a note about the project as a whole, readable by everyone who may see it and written by them as themselves. Append-only (no privilege, trigger `project_notes_immutable_*` for every writer). `src/crm/review/notes.ts` (`addNote`, `listNotes`), `NotesPanel.tsx`; dev preview `/dev/portal/notes`. Test cleanup disables the trigger inside one transaction, like comments.

## Review states (P6.4)

Table `review_events` (migration `20261130110000_review_events.sql`): one row per step (`requested`, `approved`, `changes_requested`) per site version; a version's state is its latest step (`seq`). The rules live in the trigger `review_events_check_insert`, which raises `review:stale`, `review:role` or `review:state`, and `src/crm/review/review-state.ts` maps those words to codes. Only the latest version can be reviewed; only admin/team ask; an answer needs an open request; changes need a note; the site row is locked while a step is written. Append-only; test cleanup disables `review_events_immutable_row` inside one transaction.

## Transactional email (P6.5)

`src/crm/email/`. Email on review requested, comment added, changes approved and changes requested. Provider-neutral: a provider's SDK or types exist only in an adapter file (a test fails if `nodemailer` is imported anywhere else).

- `types.ts`: `EmailSender` (`send(message)` returns a `SendResult`, never throws) and `EmailMessage`. `adapters/smtp.ts` (generic SMTP, the only file that imports `nodemailer`, TLS required) and `adapters/local.ts` (Mailpit: plain SMTP on 127.0.0.1:1025, development only). `registry.ts` maps `EMAIL_PROVIDER` (`local` or `smtp`; empty means email is off) to an adapter. **A new provider is one adapter file plus one line in `registry.ts`**, and it must pass the contract in `tests/crm/email-adapters.test.ts`.
- `templates.ts`: our own templates, plain string building with every value escaped; each returns `{ subject, html, text }` before any adapter is called. Agency name, logo (the public `media` bucket) and support address come from `organisation_settings`; the sender name is `email_sender_name`, else `agency_name`.
- `outbox.ts` and table `email_outbox` (migration `20261130120000_email_outbox.sql`, server only, no policy): `enqueueEmail` writes a finished message once per (source, recipient, kind); `drainOutbox` claims due rows with `claim_email_outbox` (`skip locked`, a 10-minute lease), reads the address from Auth at send time (no address is copied into the table), and records `sent` with the provider's message id, or retries with a pause of 1, 2, 4, 8 minutes, or closes as `failed` (permanent error, no address, or 5 tries).
- `notify.ts`: "the other side" is told. A client's action tells administrators and the team members assigned to the project; a team or administrator action tells the project's clients. Nobody is told about their own action. Nothing is queued when `EMAIL_PROVIDER` is empty or the organisation has no `email_sender_address`. `schedule.ts` runs it with Next's `after`, so it never delays the request; the four actions in `review/actions.ts` call it only when they saved something.
- Env: `EMAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `APP_URL` (see `.env.example`).
- **Retries on a timer (P6.5c):** `drain-request.ts` is the logic of `POST /api/email/drain` (`src/app/api/email/drain/route.ts`). It needs `Authorization: Bearer <OUTBOX_DRAIN_SECRET>` (constant-time compare); a missing or wrong secret gets an empty 401, and with no secret set on the server every request is refused. Email off or invalid answers `{"status":"off"}`; otherwise it drains once and returns only `{sent, retry, failed}`. The workflow `.github/workflows/email-outbox-drain.yml` calls it every 15 minutes. GitHub may delay or skip a run, so a retry can be late; rows are also drained after each notification and by the test button.
- **Known limit:** scheduled workflows in a public repository are disabled after 60 days with no repository activity, and a run can be dropped at busy times. If the repo goes private, re-check the Actions allowance.
