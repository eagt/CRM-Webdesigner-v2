# Testing guide

How the test infrastructure (P0.2a) is laid out and how to use it. The rules for _what_ must be tested are in `CLAUDE.md`.

## Kinds of test

| Kind | Command | Where | Needs |
| --- | --- | --- | --- |
| Unit | `pnpm test` | `src/**/*.test.ts`, `tests/**/*.test.ts` | nothing |
| Component + axe | `pnpm test` | `src/**/*.test.tsx`, `tests/**/*.test.tsx` | nothing |
| Integration (incl. RLS) | `pnpm test:integration` | `tests/integration/**/*.test.ts` | local Supabase running (`pnpm db:start`) |
| Screenshots | `pnpm test:screenshots` | `screenshots/*.spec.ts` | Chromium installed |
| End-to-end | `pnpm test:e2e` | `e2e/*.spec.ts` | Chromium installed; local Supabase running for the specs that sign in and write sites (P3.9, P4.1, P4.11, P4.12, P5.1) |
| **Everything** | `pnpm test:all` | | all of the above |

`pnpm test:all` runs typecheck, lint, format check, unit and component tests, integration tests, then Playwright (e2e and all seven screenshot widths) in one run, so the app is built once. It stops at the first failure.

Run only one Playwright invocation at a time on this machine.

### The /dev preview pages and `ENABLE_DEV_PREVIEWS` (P3.8)

`/dev/generation/<state>`, `/dev/site-import/<state>` (P7.5) and `/dev/site/<fixture>/<page>` are fixed-data views for the screenshot and e2e tests, not part of the product. They are served only when `ENABLE_DEV_PREVIEWS=true`; without it every `/dev/*` address is a 404 (a Vercel preview, production, a plain `pnpm build && pnpm start`).

- **It must hold at build time and at serve time.** The pages are generated at `pnpm build` (`generateStaticParams`). Built without the flag, nothing is prerendered (the build lists only `/dev/generation/off` and `/dev/site/off`, placeholders that render as a 404, because Cache Components needs at least one param). Built with the flag and served without it, `src/proxy.ts` still answers 404, because it reads the flag on every request.
- `playwright.config.ts` sets it for the build and the server; `.github/workflows/ci.yml` and `linux-screenshot-baselines.yml` set it for the build step and the Playwright step. `.env.example` has it commented out. Never set it on Vercel.
- To run the app with the previews by hand: `ENABLE_DEV_PREVIEWS=true pnpm build && ENABLE_DEV_PREVIEWS=true pnpm start`.
- Tests: `tests/app/dev-previews.test.ts` (the flag, `isPreviewState`, the guards, the proxy) and `e2e/dev-previews.spec.ts`. The e2e uses one build and two servers: the default one on port 3100 with the flag on, and a second one on port 3101 serving the same build with the flag off, so it covers "built with, served without" without a second build.
- **Checked by hand** (needs a second build, so it is not in CI): `pnpm build` with no flag, then `.next/server/app/dev` holds only the `off` pages and the dynamic shells, and `next start` answers 404 for `/dev/generation/done`, `/dev/generation/constructor` and `/dev/site/valid-studio`.

### Sign-in, and the specs that write sites (P5.1)

The stopgaps of P3.8a and P3.9 (`ENABLE_QUESTIONNAIRE`, `ENABLE_E2E_ACTOR`, a third server on port 3102, a stored-site preview under `/dev`) are gone. Everything signs in the way a person does.

- **Two servers, one build.** Port 3100 (previews on) and port 3101 (previews off, for the 404 checks). Both get the address, publishable key and secret key of this machine's Supabase stack from `supabase status -o env` (`playwright.config.ts`, whatever `.env.local` holds, so a run can never sign in against or write to a hosted project) and have `ANTHROPIC_API_KEY` cleared. Port 3100 also has `AI_ALLOW_LOCAL_SERVICE=true`, so an organisation can point at the fake AI below.
- **The seeded administrator** (`e2e/support/e2e-stack.ts`, `seedTestOrganisation`): a real Auth account (made with the Auth admin API, a `.invalid` address that no mail can reach), a membership as `admin`, an organisation, a project and AI settings pointing at the fake service. `e2e/support/sign-in.ts` (`signInOnce`) signs in through the real sign-in page once per spec and keeps the session in `test-results/e2e-state-<spec>.json`, so every page of that spec starts signed in (`test.use({ storageState })`). Supabase limits sign-ins (30 per five minutes locally), which is why it is once per spec. **Playwright gives `browser.newContext()` the `use` options of the file, `storageState` included**: a context that must be a visitor passes `storageState: ANONYMOUS`.
- **No real AI call, with the real AI code:** unchanged from P3.9. The spec starts a fake OpenAI-compatible service on 127.0.0.1 (`startFakeAi`) that answers a forced tool call with the recorded fixture `tests/fixtures/claude/site-content-bakery.json`, and stores its address in the organisation's AI settings, so the app's real provider code, repair, retry and usage log run. The browser has every other host cut off, and the usage log and the number of requests the fake got are asserted.
- **One organisation, so one spec at a time.** The specs that seed it (`questionnaire-to-site`, `editor-shell`, `edit-answers`, `keep-team-work`, `auth`, `admin`, `review`) are one Playwright project each, chained with `dependencies` (`e2e-questionnaire` → `e2e-editor` → `e2e-answers` → `e2e-keep-work` → `e2e-auth` → `e2e-admin` → `e2e-review`). A new spec that seeds it goes at the end of the chain and into `ORG_SPECS`.
- **What the specs prove about sign-in:** `e2e/auth.spec.ts` (wrong password and unknown email give one message; sign in, the account, a reload, sign out; `next` only follows a path on this site; an administrator invites a client, the client opens the link, chooses a password, signs in, is not an administrator; a repeated invite replaces the link; a spent or bad link says so with a fixed notice; axe on every screen) and, in the other specs, that a visitor is sent to `/sign-in?next=…` from the questionnaire, the editor and the answers screen and sees nothing of a site, and that the `/dev/questionnaire` form cannot write ("You are not signed in").
- **`/questionnaire` and `/dev/questionnaire`.** The real page (`/questionnaire`) needs a session. The form's own tests (screenshots, `e2e/questionnaire.spec.ts`) use `/dev/questionnaire`, the same screen without the signed-in frame, served only with `ENABLE_DEV_PREVIEWS=true`; its server action refuses anyone who is not signed in, which `e2e/questionnaire.spec.ts` and `questionnaire-to-site.spec.ts` assert.
- **A build with no Supabase settings must not bake in a redirect.** CI builds without them. `createSessionClient` therefore awaits `connection()` before it looks at the environment; checked by building with `NEXT_PUBLIC_SUPABASE_URL` unset and running the specs (before the fix, Next prerendered the sign-in redirect into the static shell of every signed-in screen).
- **Unit and component:** `tests/crm/auth/` (`safe-next` open-redirect cases, `createInvite` with a fake Auth admin API, `actorFor`, the four actions, and the three screens with axe), `tests/app/proxy-auth.test.ts` (visitors redirected with `next`, a signed-in person gets the response that carries the renewed session, the matcher, `/dev` never asks about a session), `tests/app/sites-load.test.ts` (the loaders read only the signed-in person's own organisation), `tests/crm/generation-no-anonymous.test.ts` (nobody signed in: nothing read, called or written).
- **Integration (`tests/integration/auth.test.ts`, real Auth server and database):** sign-up is closed (`signup_disabled`), password sign-in, a password under the minimum is refused, an invitation makes an account, a membership and a link that works once, an address with an account is refused, an invitation still waiting gets a new link (the old one stops working) and its role stays, a team member cannot invite, an invitation lands in the inviter's own organisation, `actorFor` gives the person's own organisation and its oldest project and never another organisation's.
- **By hand:** `pnpm db:start`, then `pnpm exec playwright test --project=e2e-auth`. Run one Playwright invocation at a time. `supabase/config.toml` has `[auth] enable_signup = false` (keep `[auth.email] enable_signup = true`: false switches the whole email provider off), a 10-character minimum password and a 24-hour invitation expiry; restart this project's stack (`pnpm db:stop && pnpm db:start`) after changing it.

### The editor shell (P4.1)

`src/editor` (the page list, the section list and a live preview; `src/editor/README.md`) is a pure component that takes the spec as a prop, so it is tested without a server where it can be and with the real stack where it must be.

- **Unit and component (`tests/editor/`):** `state.test.ts` (selection and `reconcile`), `outline.test.ts` (the two lists, every section type has a distinct label), `preview.test.tsx` (the preview is the renderer's own document, hidden sections drawn, links under `/preview`, no script, text escaped; `pageSlugOfHref`, `findSectionElement` and `showSelection` on the real renderer's HTML), `preview-pane.test.tsx` (link interception, the outline, focus back on the frame), `editor-shell.test.tsx` (every control, focus, the live region, odd specs, **axe on the shell** with `iframes: false`). jsdom does not load an iframe's `srcdoc`, so `preview-pane.test.tsx` writes it into the frame and fires `load`, as a browser does; the frame has its own window, so `scrollIntoView` is stubbed there.
- **Two addresses:** `/dev/editor/fixture/<name>` (fixed data, `ENABLE_DEV_PREVIEWS=true` only; the screenshot tests and one e2e check) and `/sites/<site id>/editor` (P5.1: a real, signed-in address that reads a stored site of the signed-in person's own organisation, `src/app/(app)/(signed-in)/sites/load.ts`; a visitor is sent to sign-in, an id of another organisation or one that does not exist is the 404 page). The editor sits in the signed-in group without the account header, so its own "Skip to the preview" link stays the first Tab stop (`SignedInGate` instead of `SignedInShell`).
- **e2e (`e2e/editor-shell.spec.ts`, signed in, port 3100):** the test saves the studio fixture as version 1 through `createSite` (never by hand), opens the editor, and checks the lists, the preview (the spec's heading, language, landmarks, tokens), **axe with contrast** on the editor and on the document the frame shows, the keyboard path (skip link, a page, a section, focus kept), a link inside the preview selecting that page, the hidden and not-yet-designed sections, **that no version was written**, the 404 page for an unknown site, and the real 404 on ports 3100 and 3101. The preview frame is sandboxed (no scripts, so no timers), so axe cannot run inside it: the test runs it on the frame's `srcdoc` in a page of its own at the frame's size.
- **One organisation, so one spec at a time:** see "Sign-in, and the specs that write sites (P5.1)".
- **Screenshots (`screenshots/editor.spec.ts`):** the first page, another page with a section selected, and a page with a hidden and a not-yet-designed section, at every width, on `/dev/editor/fixture/valid-studio` (requests to other hosts are refused, so system fonts and no fixture images).

### Section edits (P4.2)

- **`tests/editor/transforms.test.ts` (unit):** every transform: position, ids unique, other pages and content untouched, input not mutated, result parses with `siteSpecSchema`, the footer rule (also for an old spec with a footer in the middle), variants, one footer per page, every refusal reason.
- **`tests/editor/section-edit.test.tsx` (component, with axe):** the buttons, `aria-disabled` ends, announcements, focus kept, drag and drop with fired drag events, the library, the layout select, and axe at rest, selected, after edits, on an empty page and mid-drag. jsdom has no drag and drop of its own, so the events are fired with a fake `dataTransfer`.
- **e2e (`e2e/editor-shell.spec.ts`):** keyboard reorder, a real mouse drag (`dragTo`; the viewport is made tall first, because Playwright works out where to press before it scrolls the target into view), add then change layout, a reload dropping the draft, axe on the edited editor and preview, and the existing "no version was written" check. Playwright treats `aria-disabled` as not enabled, so the click on an unavailable button uses `force`. `selectOption` does not focus the select: focus it first.
- **Screenshots:** `section-moved`, `section-added`, `layout-changed` (and the three P4.1 ones, redone) at every width. They run on the Contact page, because the home page's top banner video loads late and moves the layout. The fixture's images are answered with a local 1x1 PNG (still recorded as attempts) instead of refused: a refused image's broken box could change size after it was \`complete\` and move the preview by up to 15px at a random time. `shot` first calls `settled`: it waits for every image to finish, scrolls the frame's own window to the selected section again (a whole pixel, and not with `scrollIntoView`, which could also scroll the editor), and waits until the position and page height hold across two reads 150 ms apart. `settled` is one shared function, `screenshots/preview-frame.ts`, used by `editor`, `editor-rights` and `editor-links` (P6.7); besides the above it switches optical sizing off on the page and the frame (macOS shapes the system font a hair differently in about 1 load in 20 otherwise) and keeps the page rendering with an empty `requestAnimationFrame` loop (a full-page capture of an idle page scrolled the preview frame by 171 px in about 7 shots in 100 at 1024 and 1280 px). The reasons and the evidence are in its comment and in P6.7 in `docs/tasks.md`. A shot of text that appears after a pause (the draft note, `AUTOSAVE_DELAY_MS`) must wait for that text first. It also hides the preview's `video` (its file is not served and Chrome draws a spinner on it; a Playwright `mask` flickered at the frame's rounded corners).

### Copy forms (P4.3)

- **`tests/editor/content-form.test.ts` (unit):** `fieldsFor` for every section type (none is empty since P8.4a), the shapes of hero, cta, services, pricing, contact (required, long text, input types, list minimums, the button's three targets), that every media, form and gallery key `sectionRefs` finds in the three fixtures comes out as a read-only reference, path helpers (immutable), blank values, pruning and `issueText`.
- **`tests/editor/transforms.test.ts`:** `updateSectionContent` (valid edit, other sections and pages untouched, input not mutated, result parses, issues with paths relative to the content for a field, an entry and the whole content, unknown page link, unknown key, `unchanged`, unknown section) and `setSectionVisible`.
- **`tests/editor/copy-edit.test.tsx` (component, with axe):** the panel at rest, selected, with problems and for a type with no design; labels and required words, `aria-invalid`/`aria-describedby`, live preview and list hint, focus kept, problems announced on blur, entries added and removed (focus, minimum, announcements), buttons (remove/add, page select, web address, anchor rule), visibility, the placeholder text of an added section, layout change keeping text, native controls only. Pricing has no design, so a test of its list checks the draft by switching sections and back. Preview text is read from the document body: the head repeats some of it.
- **e2e (`e2e/editor-shell.spec.ts`):** edit a heading by keyboard, preview follows, a missing heading is a problem (axe with it showing), fixed, and a reload drops the draft.
- **Screenshots:** `copy-form`, `copy-edited`, `copy-problems` on the Contact page, and every earlier editor shot (the panel is in all of them). Run one file with `pnpm exec playwright test --project="screenshot-*" screenshots/editor.spec.ts --update-snapshots`: extra arguments after `pnpm test:screenshots:update --` are not passed as a filter (it updates every project).

### Media library (P4.4)

- **`tests/integration/media-storage.test.ts`:** storage RLS on the real `media` bucket with real signed-in users (needs `pnpm db:start`): admin and team upload under their own organisation, a client cannot upload or remove, nobody signed in cannot, another organisation's admin can neither write, remove nor overwrite nor list, name escapes (outside the prefix, `..` climbing, upper-case id, a look-alike prefix, another organisation's prefix) are refused, a `./` segment is normalised into the same prefix, SVG is refused, files are served from the public address, `prepareUploads` signs only paths under the actor's organisation and the file arrives, refuses type/size/malformed requests, and the usage count. It inserts the fixture's two organisations and memberships into the real tables and removes them. Storage objects are removed through the API.
- **Unit:** `tests/crm/media-paths.test.ts` (prefix, path building, escape attempts), `tests/crm/media-limits.test.ts` (limit clamp, type and size checks, the storage warning levels), `tests/spec/media-helpers.test.ts` (responsive widths, `srcset`, variants schema, YouTube/Vimeo parsing, including look-alike hosts), `tests/editor/media-transforms.test.ts` (attach, replace, remove, new item in the same edit, `section.media` in step, `updateMediaItem`), `tests/editor/media-upload.test.ts` (the steps with a fake host), `tests/sections/visual.test.tsx` (`srcset`).
- **`tests/editor/media-picker.test.tsx` (component, with axe):** focus to the heading and back (Escape, Close), the library by slot kind, attach, upload with required alt text (problems tied to fields, first focused), refusals, unavailable uploads, the storage warning, YouTube link, captions rule, details and remove. No `user-event` is installed: it uses `fireEvent`.
- **e2e (`e2e-editor`):** pick by keyboard, a real upload (a PNG drawn in the browser, alt text required, stored in the local bucket, copies served as WebP, `srcset` in the preview), a YouTube link. The helper `removeTestMedia` in `e2e/support/e2e-stack.ts` removes the files.
- **Screenshots:** `media-picker`, `media-chosen`, `media-details-problem` on the Services page; the fixture host has no uploads.
- **Who may upload (X.3b):** `tests/integration/media-upload-permissions.test.ts` has every role against a site, a project and the person's own project; `tests/crm/media-actions.test.ts` the action; `e2e/admin.spec.ts` checks a client's questionnaire offers no upload.
- If every upload fails with `42P10` locally, the storage container is older than the database: `pnpm db:stop && pnpm db:start`.

### Design tokens (P4.5)

- **`tests/editor/token-transforms.test.ts` (unit):** every control produces a spec the schema accepts (each colour, the six ratios, 16 to 24 px, every radius, shadow, button and motion step, curated fonts and pairings) with the other tokens untouched, refusals (bad hex, off-scale values, unlisted or hostile font names, unknown pairing), the template-to-`custom` rule and `unchanged` leaving it alone, no mutation and no throwing for odd input, the contrast wiring (paths, one warning per colour, the suggestion passes, `applyContrastFixes`, `applyPalette`) and the large-heading/fluid rule at its limit.
- **`tests/editor/token-panel.test.tsx` (component, with axe):** labelled controls, the exact scales offered, curated fonts only (and an unlisted current font shown), preview change, focus kept, announcements, a half-typed hex tied to its field, a contrast warning with its suggestion, fix all, palette, and the large-heading warning tied to its controls. The studio fixture has one faint colour of its own, so contrast tests start from `applyContrastFixes(studio)`.
- **e2e (`e2e-editor`):** type a colour and choose a font (the preview's `--color-primary` and `--font-heading` follow), a bad hex, a too-faint colour with axe while its warning shows, the suggestion, and a reload dropping the draft.
- **Screenshots:** `design-edited`, `design-warning`, `design-large-fixed` on the Contact page; every earlier editor shot changed because the panel is in it.

### Device previews (P4.6)

- **`tests/editor/devices.test.ts` (unit):** phone below the first breakpoint, tablet exactly `md`, desktop has no fixed width, the order.
- **`tests/editor/device-preview.test.tsx` (component, with axe):** labelled group, pressed state exposed, the frame's width (and `content-box`, no transform) per device, plain buttons keeping focus, announcements, the `srcdoc` unchanged by a device, the device kept across pages.
- **e2e (`e2e-editor`):** the frame's inner width is the pane's, 390 (`md` and `sm` queries false) and 768 (both true), by keyboard, axe at the phone size, the draft and `srcdoc` untouched.
- **Screenshots:** `device-phone`, `device-tablet` on the Contact page; every earlier editor shot changed (the control is in it).

## Network guard: no real AI or scraper calls

`tests/setup/no-network.ts` runs in every Vitest project. Any `fetch`, `http` or `https` request to a host other than localhost throws `ExternalNetworkError`. A test that forgets to mock fails loudly instead of spending money or hitting a real site. Localhost stays open for the local Supabase stack.

## Integration tests and the database

- `pnpm test:integration` runs `supabase db reset --local` once before the files run: migrations, then `supabase/seed.sql`. Every run starts from the same state.
- **That wipes this project's local database** (and nothing else). Do not keep dev data you care about in it. The global setup refuses to run unless the stack reports a localhost URL.
- Files run one at a time because they share the one database.
- Connection details come from `supabase status -o env`, so no keys are stored anywhere. Helpers are in `tests/helpers/supabase.ts`: `serviceClient()` (bypasses RLS), `anonClient()`, `withPg()` (direct SQL).
- Tests that create data clean up after themselves. The next run resets anyway.
- `tests/integration/core-tables.test.ts` (P1.5) asserts that organisation #1 exists after the reset, so a broken seed is caught. Tests that write to the real tables (`organisations`, `projects`, `sites`, `site_versions`) run inside a transaction that is always rolled back (`inRolledBackTx`), because `site_versions` rows can never be deleted. Do not write to those tables through the API in a test; it would leave rows until the next reset.
- `tests/integration/organisation-settings.test.ts` (P1.5a) asserts that organisation #1's settings row exists after the reset. The same rule applies: writes run in a rolled-back transaction. The helpers `inRolledBackTx` and `failure` (run a statement that must fail, in a savepoint) are in `tests/helpers/transaction.ts`. The few tests there that must commit, to read through the API, create their own organisation and settings row with `withPg` and remove them in a `finally` (`service_role` has no `DELETE` on the table, so cleanup goes through the direct connection).
- `tests/integration/keepalive.test.ts` (P1.5c) makes the same `POST /rest/v1/rpc/keepalive` request as the scheduled workflow: the publishable key gets a timestamp; the secret key and a signed-in user get `42501`; the function's ACL is `anon` and the owner only; `anon` and `authenticated` hold no privilege on the five tables. A request with no key is not tested: the local gateway lets it through as `anon`. The hosted gateway's refusal was checked by hand (see `docs/deployment.md`). The workflow file is checked with [actionlint](https://github.com/rhysd/actionlint) (MIT) when it changes; it is not part of `pnpm test:all`.
- `tests/integration/site-repository.test.ts` (P1.6) tests the repository through the API (`serviceDb()`), so its writes are committed. `SiteFixtures` (`tests/helpers/site-fixtures.ts`) creates the organisation, projects and authors it needs and removes them, and every site and version in them, in `afterAll`. `site_versions` rows cannot be deleted, so `cleanup()` switches the immutability trigger off inside one transaction as the table owner (`ALTER TABLE ... DISABLE TRIGGER` is transactional, so the trigger is on again at commit). That is a test-only door on the local database: no app role can do it. Cleanup matters because `rls-helpers.test.ts` asserts there are no `auth.users` and `core-tables.test.ts` that organisation #1 is the only organisation, and file order is not fixed. Use it only for tests that must go through the API; everything else stays in `inRolledBackTx`.
- Unit tests of code that takes a Supabase client use `fakeSupabase` (`tests/helpers/fake-supabase.ts`): responses are scripted per table in the order the code queries, every chained call is recorded, and an unscripted query fails the test. `tests/crm/site-repository.test.ts` uses it, and wraps `migrateSpec` in a spy to prove every read goes through it (no older schema version exists yet to migrate for real).
- `tests/helpers/organisation-settings-cases.ts` holds lists of good and bad values (emails, names, logo paths, `features`, `limits`). The unit tests run them against the Zod schema and the integration tests against the database, so the two are held to one list. A case marked `db` says where the database is looser on purpose.

## Spec fixtures (P1.8)

`tests/fixtures/spec/` has three valid specs (`valid-small`, `valid-studio`, `valid-restaurant`), `invalid/` (23 files, each `valid-small` broken in one rule family) and `old-versions/` (P2.1: `v1-studio` and `v1-loose-tokens`, specs written by schema version 1). `tests/spec/fixtures.ts` loads them and holds `invalidCases`: for each invalid fixture, the exact issue paths and the `migrateSpec` error code it must produce.

- `tests/spec/fixtures.test.ts` (unit): coverage of the valid set, then every valid fixture through the schema, `migrateSpec`, a JSON round trip and the diff, and every invalid fixture through the schema, `migrateSpec`, `createSite`, `saveSite` and `getVersion` (with `fakeSupabase`).
- `tests/integration/spec-fixtures.test.ts`: the same fixtures against the real tables: create, save twice, read, diff, restore, list; and the invalid ones refused on write, unreadable on read, and (no `schemaVersion`) refused by the database. The old-version fixtures are stored raw (`SiteFixtures.rawSite`) and must read back migrated while the stored row stays as written, and a save on top of one writes version 2 in the current schema. It commits rows and removes them with `SiteFixtures`, as `site-repository.test.ts` does.
- `tests/spec/tokens.test.ts` (P2.1) covers the token schema, the scales and `DEFAULT_TOKENS`; `tests/spec/migrations.test.ts` covers the real migration steps (the 1 → 2 step, with the old-version fixtures).
- `tests/spec/palette.test.ts` and `tests/spec/color.test.ts` (P2.2) cover the palette generator and its colour maths: determinism, validity against the colours schema over a 4,096-colour grid, a hue sweep and hand-picked extremes, the documented contrast on the background (text 14:1, secondary 6:1, states 4.8:1), the relationships between colours, and that `DEFAULT_TOKENS.colors` has the generator's shape and passes AA. The contrast formula is checked against reference numbers that do not come from the code (21:1, #767676 at 4.54:1, the P2.1 hand figures).
- `tests/spec/contrast.test.ts` (P2.3) covers the contrast checker, the shade adjuster, the warning API and `adjustColors`: the WCAG thresholds exactly at the boundary (`#767676` / `#777777` for 4.5:1, `#949494` / `#959595` for 3:1), every pair the checker measures, `DEFAULT_TOKENS` and every `generatePalette` output over the 4,096-colour grid (only the primary may be flagged, and exactly when it is under the ratio), light, dark, grey and yellow primaries, the adjuster against a brute-force search (reaches the ratio, keeps the hue, smallest step, deterministic, no-solution) and that nothing mutates its input. The test carries its own copy of the WCAG formula as an oracle, and known published pairs as reference numbers.
- Adding a rule: add an invalid fixture and its `invalidCases` entry. Adding a section type or variant: use it in a valid fixture. Raising the schema version: add an `old-versions/v<N>-<name>.json` for every older version.

- **`tests/integration/access-model.test.ts` (P5.2):** the access tables (RLS on, no policy, no privilege for `anon`/`authenticated`, full for `service_role`), every constraint (member of the organisation, project of the organisation, assignment before a grant, the project's own site, capability and section id formats, duplicates, cascade on removal, memberships and projects protected), and the repository over the API (assign once, wrong organisation or project refused, exact capability and section sets, a refused write changes nothing, a client never gets `delete`).

- **`tests/integration/rls-policies.test.ts` (P5.3):** real sign-ins as an admin, a team member, a second team member who is not assigned, a client and an admin of another organisation, on committed rows (`SiteFixtures`, users made through the Auth admin API and deleted after). Covers: nobody signed in refused on every table; what each person reads on every table; what each writes (project make and rename, assignments, capability and section grants, a client refused `delete`); versions and sites refused to everyone until P5.4/P5.5; no deletes; the AI provider settings closed to every signed-in person. A hidden row on update or delete is zero rows, not an error.

- **`tests/integration/client-no-delete.test.ts` (P5.4):** a client through the real repository (edit, add, reorder allowed; removing a section refused and nothing written; an admin and a team member may; restore refused when it drops content), the trigger kind by kind on raw rows (page, section, media, gallery, post, form, header and footer links refused for a client; an administrator may; adding allowed; swapping an id refused; first version allowed; compared with the version just before; odd shapes; a person with no membership not held to it), the `delete` capability refused for a client (insert, update, and a team member holding it cannot become a client), and the helper functions not callable by people.

- **`tests/integration/archive-erasure.test.ts` (P5.4a):** archive (hidden from the lists and kept by id; no new version while archived, and again after un-archiving; an archived project hides its sites; the repository's `archived` code; twice keeps the first time; another organisation's id is not found; the default project skips archived; a person's session cannot change `archived_at` but still reads an archived site) and erasure (the functions are executable by the owner only; `erase_person` moves versions, stamps, AI usage and removes access, keeps the history, leaves the guards on, refuses the only administrator and the placeholder, and a repeat run is refused; `erase_project` deletes exactly one project's rows and counts them).

- **`tests/crm/save-permission.test.ts` (P5.5, unit, no database):** one refused-then-allowed case per rule of the table in `src/crm/save-permission.ts`: roles (administrator, client, a team member not on the project), revision stamps and key order are not changes, section content with and without a limit, add and reorder (within a page, across pages, pages), delete (section with and without the section, media, gallery, form, links, page), design, publish, media, every site-wide kind, several denials at once, restore. **`tests/integration/save-permissions.test.ts`:** the same rules applied by `saveVersionFor`, `restoreVersionFor`, `listHistoryFor` and `compareVersionFor` with real memberships, assignments, capabilities and section grants; a refused save writes nothing; the diff is taken from the stored version, not the claimed base.

- **Admin screens (P5.6):** `tests/integration/admin.test.ts` (the logic against the real database and Auth admin API: people and addresses, roles and the last administrator, a person's access exact and per project, clients get the assignment only, another organisation refused, the AI provider saved, kept, re-asked for, cleared, and the key never in a view), `tests/crm/admin-actions.test.ts` (every action refuses a non-administrator before calling anything; form data is read as the screens send it; refusals become sentences, never a key), `tests/crm/admin-screens.test.tsx` (the three forms with axe: what they show, what they send, refusals, a refused save keeps the address and clears the key), `tests/app/proxy-auth.test.ts` (the `/admin` addresses are protected) and `e2e/admin.spec.ts` (the screens in a browser with axe: people, a person's access kept across a reload, a role change, the last administrator, the AI service, a team member and a visitor).

- **UI gating (P5.7):** `tests/crm/save-permission.test.ts` also proves the editor's flags agree with the server's refusals for every combination of rights; `tests/editor/rights.test.tsx` (open editor adds nothing; each closed part with its reason, axe on closed states, a limited member opens and closes with the selected section, a client can only look); `e2e/admin.spec.ts` (a limited team member's editor in a browser, with the allowed save accepted by the server, and a client's); `screenshots/editor-rights.spec.ts` (limited on and off their section, client, seven widths).

- **`tests/integration/permissions-table.test.ts` (P5.8):** the brief's permissions table row by row and role by role, each row naming its layer (POSTGRES or SERVER), rows with no feature yet as `it.todo`, and the cross-organisation sweep (every table, writes, saves, history, files). Add a row here when a row is added to the brief's table, and turn a `todo` into a test when its task lands.

- **Client questionnaire (P5.9):** `tests/integration/client-questionnaire.test.ts` (answers saved as version 1 by the client with nothing in `ai_usage`; `already_done`; archived sites do not count; not on the project, another organisation's project, invalid input; an invitation that carries a project: assignment, `next`, reissue, nothing left behind on refusal), `tests/crm/client-questionnaire.test.tsx` (the client's form states, the one path an invitation may carry, no AI module in the client path), `tests/crm/auth/actions.test.ts` and `tests/app/proxy-auth.test.ts`, and the whole journey in `e2e/admin.spec.ts` (invite, link, password, questionnaire, send, version 1, no usage, reopening, another project refused).

- **Team writes (P5.10):** `tests/integration/team-writes.test.ts` (a client, a stranger and another organisation refused before anything is called or spent, a client's section and first write refused, nothing of the site shown to a refused person; an assigned team member writes version 2 on a client's version 1 with usage logged; the daily limit ends it; a stale version is refused before the AI), `tests/crm/generation-run.test.ts` (the permission is asked first), `tests/crm/auth/resolve-actor.test.ts` and `tests/integration/auth.test.ts` (a team member's project).

## RLS baseline (P0.4)

Migration `20261125233647_rls_baseline.sql` adds an event trigger that enables RLS on every table created in `public` (`CREATE TABLE`, `CREATE TABLE AS`, `SELECT INTO`, partitioned tables). With RLS on and no policy, `anon` and `authenticated` get nothing, so a table is only reachable once a migration adds an explicit policy. Migrations should still write `alter table ... enable row level security` themselves, so the intent shows in review.

`tests/integration/rls-baseline.test.ts` fails if any table in `public` has RLS off (`tablesWithoutRls` in `tests/helpers/rls-audit.ts`), and checks the auto-enable and the deny-by-default behaviour. If it fails after your migration, enable RLS on the named table and add the policies it needs.

## RLS test helpers

`tests/helpers/rls.ts` signs in as real Supabase Auth users, so policies run exactly as in the app (PostgREST with a user JWT).

Personas: `admin`, `team`, `client` (all organisation A) and `outsider` (admin of organisation B).

```ts
beforeAll(setupRlsFixture);
afterAll(teardownRlsFixture);

const db = await signInAs("client"); // a supabase-js client acting as that user
const { error } = await db.from("rls_fixture_items").insert({ ... });
expect(error?.code).toBe("42501");   // RLS violation
```

Two things to remember when asserting:

- A blocked `insert` returns an error (`42501`).
- A blocked `update` or `delete` does not error. RLS hides the rows, so zero rows change. Assert on the returned rows (`.select()`) and re-check with `serviceClient()`.

### Connecting to the real tables later

The real tables do not exist yet, so the helpers use a test-only schema, `tests/db/rls-fixture.sql` (`rls_fixture_orgs`, `rls_fixture_memberships`, `rls_fixture_items`). It is created before a test file and dropped after. It is never a migration.

P0.4 and P1.5 have landed, but the swap waits for **P5.2** (decided in P1.5): the real `organisations` table exists, but `memberships` does not, and the helpers need both to say who belongs where. The fixture's own organisations (`...0a`, `...0b`) are separate from the real organisation #1. P1.5's own tests do not use the fixture for data; they only use it to get signed-in users and check that the real tables refuse them.

When P5.2 lands:

1. In `tests/helpers/rls.ts`, rewrite `seedMembership` to insert into the real `organisations` and `memberships` tables (the service client bypasses RLS). It is the only place that decides who belongs where.
2. Delete `rls-fixture.sql`, `rls-fixture-drop.sql` and the fixture setup calls.
3. In the tests, swap `rls_fixture_items` for the real tables (`projects`, `sites`, `site_versions`, ...). The persona and assertion patterns stay the same.
4. Add the policy-specific cases from P5.8 (one per row of the permissions table, per role, plus cross-organisation).

## Import boundaries (P0.7)

`tests/lint/import-boundaries.test.ts` runs the real ESLint config on snippets "placed" at paths like `src/sections/hero/Hero.tsx` and checks that forbidden imports (for example `sections` importing `crm`) are reported and allowed ones are not. It runs in `pnpm test`. When you change `importBoundaries` in `eslint.config.mjs`, add a forbidden and an allowed case for the change.

## No hard-coded design values (P2.6)

`tests/lint/design-values.test.ts` tests the check that keeps section components on design tokens. It has three layers, all in `pnpm test` (the same checks run in `pnpm lint`, so CI enforces them twice):

- **The policy, `checkDeclaration`** (`tools/design-lint/design-values.mjs`): tables of declarations that must be reported (hex, `rgb`/`hsl`/`oklch`, named colours, font names and stacks, `px`/`rem`/`em` in margin, padding, gap, width, height, inset and font-size, custom properties outside the contract, `!important`, CSS escapes) and of declarations that must pass (every contract token, the documented allow-list in `src/sections/README.md`).
- **CSS files, `checkCss` and the command `node tools/design-lint/check-css.mjs`**: a stylesheet snippet with lines, nesting, comments and strings; media queries on the exact breakpoints (a number that is not one is reported); `.module.css` files at any depth in a temporary folder; Sass and Less files refused; the command's exit code and `file:line` output; and the real `src/sections` folder, which must be clean.
- **The ESLint rule `design/no-hardcoded-design-values`**: TypeScript snippets linted "as if" they lived at `src/sections/hero/Hero.tsx` (inline `style`, template strings, concatenation, variables, spreads, `CSSProperties` objects, `createElement`, `el.style`, `<style>`, stylesheet imports), and the same raw values at `src/renderer/tokens-css.ts`, `src/app/` and other folders, which must pass.

Two drift tests keep the check honest: the allowed custom properties must equal the keys of `tokensToCssVariables(DEFAULT_TOKENS)`, and the allowed `@media` widths must equal `BREAKPOINTS` plus `OPTIONAL_BREAKPOINTS`. When a token or a breakpoint is added, change `TOKEN_GROUPS` or `ALLOWED_MEDIA_WIDTHS` in `design-values.mjs` and the test tells you if you forget. When you widen the allow-list, add a case to both tables and a row (with its reason) to `src/sections/README.md`.

## Accessibility (axe)

`tests/helpers/axe.ts` provides `expectNoA11yViolations(container, { page? })`, checking WCAG 2.2 A and AA rules. Every section component and editor UI test must call it.

```tsx
const { container } = render(<Hero {...props} />);
await expectNoA11yViolations(container);
```

- Pass `{ page: true }` only when rendering a whole page, so landmark rules apply. Section components sit inside a page's landmarks, so `region` is off by default.
- `color-contrast` is off in these tests because jsdom has no layout, so axe cannot compute colours. Contrast is covered by the contrast checker (`tests/spec/contrast.test.ts`, P2.3, on the colour tokens), by `tests/renderer/css-contrast.test.ts` (P2.9, on the pairs the stylesheets paint) and by the screenshot pass.
- Pass `extraRules: [...]` (axe rule ids) to also run best-practice rules that are not in the WCAG tags, such as the landmark rules, `skip-link` and `heading-order`. `tests/renderer/page-landmarks.test.tsx` does, for every fixture page.

### Section component tests (P2.7)

`tests/sections/` has one file per section type (`hero`, `about`, `services`, `contact`, `footer`) and `registry.test.tsx`. Each test builds its section like the renderer will: `build(type, variant, options)` in `tests/sections/helpers.tsx` starts from the example in `tests/spec/section-examples.ts`, lets the test edit the content or the spec, **parses the result with `siteSpecSchema`** (so content is always valid) and makes the `SectionContext`. `renderSection(built)` renders it through `SectionView`. Reuse these; do not write content by hand.

- Every variant is run through `describe.each(sectionVariants.<type>)`, so a variant added to the spec list without a component fails the registry test, and one without tests fails by being absent from the list.
- Every test calls `expectNoA11yViolations`. For markup with an `<iframe>` (YouTube, Vimeo) pass `{ iframes: false }`: jsdom cannot load a frame.
- Edge content is covered per type: missing optional fields, one item, many items, very long words and text.
- The contact form tests stub `fetch` with `vi.stubGlobal` (real network is blocked anyway) and cover: labelled controls for every field type, post to the spec's endpoint with the entries, success announcement and focus, alert on a refused or failed send with the entries kept, field errors (`aria-invalid`, `aria-describedby`, focus on the first invalid), and the plain-HTML form (`action`, `method`) that works without scripts.
- `registry.test.tsx` also checks the styling contract on rendered markup (every class is styled in a listed stylesheet, only `section-*` and section-block names, no `style` element, any inline custom property is in the contract), that `sectionStylesheets` lists every `.css` file in `src/sections`, the heading levels (`h1` only in the hero, no skipped level), and renders every implemented section of the valid fixture specs.
- jsdom has no layout: whether the CSS looks right is for the screenshot tests (P2.10).

### Site renderer tests (P2.8)

`tests/renderer/` holds the spec-to-page tests; `e2e/site.spec.ts` the browser check. `tests/renderer/helpers.ts` loads the valid fixtures with `import.meta.glob` (not `tests/spec/fixtures.ts`, which builds a file URL that jsdom cannot read), so the same helpers run in the unit and the component project. `editedSpec(name, edit)` changes a fixture as plain JSON and then parses it with the real schema, so a test can only build a spec the renderer might receive.

- `links.test.ts`: `pageHref` in both styles (root with and without a base path, relative from any depth), `pageFilePath`, `createHrefOf` for page, anchor and external targets and for a missing page.
- `head.test.ts`: title template, page overrides, description, `noIndex`, og image (site, page, none, path plus domain), favicon, `lang`, and the font address: curated, none for the export, none and named for an unlisted Google family (which would throw if the address were built), none for uploads.
- `page.test.ts`: slugs and the home page, hidden sections skipped (and shown with `includeHidden`), types without a component skipped with their reason, footers after the main sections, navigation with the current page, base path and relative links, the section context, and that the spec is not changed.
- `html.test.ts`: the static document (doctype, `lang`, title, description, og and favicon tags), the stylesheet order (tokens, page rules, then the section files in `sectionStylesheets` order) and that it is not HTML-escaped, `stylesheetHref`, no Google request when `fonts: "none"`, one `h1` and the landmarks in order, determinism for every fixture page and with reversed key order, escaping of hostile text, and the boundary (the invalid fixtures, `null`, `{}` and the like throw a `ZodError`). For every valid fixture page: no address, `src` or form `action` on one of our domains (`FIRST_PARTY_DOMAINS` and patterns from `@/spec`), forms post only to the spec's endpoints, and relative links in the export form.
- `page-a11y.test.tsx` (component project): every page of every valid fixture, as the complete document of the live site and of the export, loaded into jsdom and checked with `expectNoA11yViolations(document.documentElement, { page: true, iframes: false })`. The stylesheet is linked (`stylesheetHref`), not inline, so jsdom does not try to parse every rule. Colour contrast needs a browser (P2.9 and the screenshot pass).
- `e2e/site.spec.ts`: the dev site at `/dev/site/<fixture>/<slug>` has the spec's `lang` and title, one `h1`, the landmarks, the token and section CSS applied, working navigation with `aria-current`, a nested page, a hidden footer left out, a 404 for an unknown fixture or page, and `noindex`.
- `page-landmarks.test.tsx` (P2.9): per page of every valid fixture, the skip link is the first element and first focusable one and points at the `<main>` that has `tabindex="-1"` (also with no header and in the export rendering); one banner only with a header, one `main`, the footers are `contentinfo` after `main`, every `nav` has its own name; one `h1` where there is a hero and none otherwise, no skipped heading level; no positive `tabindex`; and axe with the best-practice rules (`bypass`, `skip-link`, landmarks, `heading-order`).
- `css-contrast.test.ts` (P2.9): measures every text pair (4.5:1) and non-text pair (3:1) the CSS paints: text, muted text, buttons, input borders, error text, focus ring and skip link on page, card, form, hover and soft-button surfaces, and the hero panel over every grey photo from black to white. The tints are read out of the CSS text, so a changed percentage changes what is measured. Run for the default tokens, each fixture and palettes from `adjustColors(generatePalette(brand))`. It failed before two fixes (a 90% hero panel and a tinted contact form).
- `e2e/a11y.spec.ts` (P2.9, real Chromium, at 320, 390 and 1280px, every fixture page, network to other hosts blocked): no horizontal scroll; every interactive element at least 44x44 (a checkbox: its label; embedded `video` and `iframe` are not measured); the skip link is off screen until Tab, the first stop, on screen with focus, and Enter moves focus to `main#main`; Tab visits every control in document order and each shows `:focus-visible` with a solid outline of at least 2px in the primary colour. Embeds are hidden for the walk (their inside is not ours).
- The P2.6 check and the import boundaries cover the new files: `src/renderer` may import `@/sections` and `@/spec`, and nothing from `editor`, `crm`, `ai` or `export`.

## Screenshots

`screenshots/*.spec.ts` run once per width: 320, 360, 390, 430, 768, 1024 and 1280px (`screenshots/widths.ts`, one Playwright project each). Baselines are saved next to the spec in `*-snapshots/`, named per width and platform.

### Section screenshots (P2.10)

`screenshots/sections.spec.ts` takes a full-page screenshot per page and width (17 pages x 7 widths):

- **`variant-<type>-<variant>`**: one page per implemented section variant at `/dev/site/variants/<slug>` (hero centered, split, background; about text, image-left, image-right; services grid, list; footer simple, columns; contact split and stacked, each with a form and as `-no-form`, details only). The content is deliberately awkward: a 31-letter word in headings, long button labels, seven cards, a portrait photo. The pages are made by `src/app/(site)/dev/site/variants.ts` from `valid-studio` (media, forms, footer links) and the tokens of `valid-small`, and parsed with the real schema. A test in the spec fails when an implemented variant has no page. When P8.1 adds a type, add it to the list in that test and give it content in `variants.ts`.
- **`template-<id>`** (P10.1): the home page of the bakery questionnaire site built with each template in `TEMPLATES`, so a new template gets its seven shots by being added to the list.
- **`fixture-<name>`**: the home page of each valid fixture, as a site looks with its header and footer. `valid-restaurant` has `fluid: false` with an 18px body and ratio 1.333, so its heading is the largest step the scale gives at 320px.

How the pages are made stable (no network, so nothing depends on another host): every request to another host, and `/media/*`, is intercepted. Images (the fixtures' photos are on `.example` hosts) are answered with a generated SVG whose colour depends on the address; everything else (Google Fonts, video files, embeds) is refused, so text is set in the stack the CSS falls back to (`system-ui, sans-serif` or the serif stack), which the platform gives. That is why baselines are per platform. Reduced motion is on, Playwright turns animations off, `loading="lazy"` images are made eager and decoded before the shot, and `iframe` and `video` are masked (their pixels are the browser's or a provider's). Uploaded fonts have no `@font-face` yet (P10.5), so they fall back too.

Look at the images when you change them: jsdom cannot judge layout. `e2e/layout.spec.ts` holds the layout bugs this found (each failed before its CSS fix): services grid cards touching (an unscoped `gap: 0`), the services list laid out as three columns (an unscoped `grid-template-columns`), and a large gap between the contact intro and details at 768px and wider (a form spanning two grid rows).

- Update baselines after an intended visual change: `pnpm test:screenshots:update`, then review the image diff in the pull request.
- Baselines are platform-specific: `-darwin` (your Mac, updated with the command above) and `-linux` (CI). Both are committed. Never generate `-linux` baselines locally or in a local Docker container; font rendering differs and CI would fail. Use the workflow in "Linux screenshot baselines" below.

### Questionnaire tests (P3.1)

- `tests/spec/questionnaire.test.ts` (unit): the answers schema (fixtures round-trip, strict at every level, answers version, missing steps, JSON-safe and storable in a spec), each step's rules at their exact limits (blank, trimmed, too long, optional text never empty, email, phone, language, services 1 to 8, goal, voice, pages with home, colour, logo address, font name that could break a stylesheet) and `resolveFontChoice` for every listed family. Fixtures: `tests/fixtures/questionnaire/` (`bakery`, full; `minimal`, only what is required). Reuse them for P3.2 and P3.3.
- `tests/crm/questionnaire-draft.test.ts` (unit): the draft and the answers (round trip, absent not empty, trimming, no mutation), each kind of message per field (required, too long, invalid, a service's position), that every key of the message table is a real field, the field labels, and the colour and font feedback.
- `tests/crm/questionnaire.test.tsx` (component): navigation and progress, validation (summary, `aria-invalid`, `aria-describedby`, focus), services (add, remove, limit, focus), pages, brand feedback, review and finish, the page around it, and **axe on every step** (filled, empty with errors, with warnings, as a whole page). It uses `fireEvent`; there is no `user-event` dependency.
- `e2e/questionnaire.spec.ts` (Chromium, network to other hosts blocked and asserted unused): the whole flow, Back and Edit, a keyboard-only run, validation, the colour and font messages, and at 320, 390 and 1280px: no horizontal scroll, every control at least 44px, and **axe-core run in the page with colour contrast** on every step and the review (`axe-core` is already a dev dependency; the test injects it). A test proves the check can fail (it reports pale text it is given). Helpers that fill the steps are in `e2e/support/questionnaire.ts`.
- `screenshots/questionnaire.spec.ts`: one test per width takes the first step empty and with its errors, every step filled in, the brand step with a colour and a font warning, the review and the completion page (11 images x 7 widths). Same stable-page approach as the section screenshots (no other host, system font stack, reduced motion); the native colour picker is masked. The `-linux` baselines come from the workflow in "Linux screenshot baselines", never from a local run.

### Stored answers (P3.2)

- `tests/spec/starter.test.ts` (unit): answers inside a spec (valid ones kept exactly, invalid ones reported at their path, unknown key and wrong `answersVersion` refused, legacy objects still accepted and migrated, typed read-back and `null` for URL and legacy sources) and `starterSpec` (valid and migratable for both answers fixtures, meta and SEO, description cut at a word, pages and their order, navigation, defaults, determinism, key order, frozen input, bad input, and that every page renders as a complete document). The invalid spec fixture `bad-questionnaire-answers` is in `tests/fixtures/spec/invalid/` with its entry in `invalidCases`.
- `tests/integration/questionnaire-repository.test.ts` (real local database, committed writes removed by `SiteFixtures`): create stores version 1 and reads back identical, invalid answers write nothing, saving answers writes only `source` (checked with `diffSpecs`, and version 1 keeps the old answers), invalid answers write no version, an old `baseVersion` is a conflict, a URL site is refused, another organisation's site is `not_found`, and a legacy site has `answers: null`.

### Claude integration tests (P3.3)

All in `tests/ai/`, unit project, no network (the real client is tested with an injected `fetch`; the network guard would stop a real call anyway).

- `content.test.ts`: the plan (own pages, folded into home, contact left out with a warning, each slot once), the contact details from the answers, and the answer schema (the recorded answers pass; only the plan's slots are accepted; the hero button label only when there is a button; every length limit at the boundary; HTML, blank text and a wrong number of service items are refused; the recorded invalid answer is refused at exactly three paths).
- `prompt.test.ts`: privacy (no email, phone, logo link, colour or font in the request), the questionnaire inside a fenced data block (a hostile description stays inside it), one forced tool, only the planned parts, determinism, and that the tool's JSON Schema has the same keys as the Zod schema, strict and fully required.
- `client.test.ts`: the request (URL, headers, body, signal), the key never in an error or in the body, every status class as retryable or not, `retry-after`, network failure, timeout, a reply that is not JSON, a missing key, the browser guard, and `claudeClientFromEnv` (null without a key; the model override).
- `generate.test.ts`: one call when valid (usage from the fixture); an invalid answer sent back with the issues and a valid repair accepted; give up after the repairs with the last issues and the tokens of every call; `maxRepairs: 0`; an extra tool call answered; retry with doubling backoff and `retry-after`; retry limit; no retry for a 401; no tool call (text, refusal); truncation; invalid answers refused before any call; input not mutated; and `generateSpecFromAnswers` for the full and the minimal answers.
- `apply.test.ts`: the spec is valid and built from code (ids, variants, hero button target, contact details, footers), unique section ids, anchor target on a one-page site, no contact for no details (and the warning), the starter's source, tokens, navigation and titles kept, frozen inputs and key order, and that every page renders with its text, escaped.

### Brand style to tokens (P3.4)

`tests/spec/brand.test.ts` (unit): `brandColors` (default palette when no colour, a fresh object, a good colour kept exactly, a pale one moved with only the primary changed, and over a 735-colour grid: valid, passes every AA check, and `adjusted` set exactly when the primary moved), `brandFonts` (default pairing per mood, a listed name for both roles, heading-only and body-only fonts, an off-mood font used, an unlisted name never used, and for every listed font in every mood: valid tokens, listed families, a loadable Google address), `brandToTokens` (only colours and fonts differ from the defaults, the type scale untouched, the fixtures' tokens, determinism, no shared state, CSS that carries the colour), and that `starterSpec` stores these tokens. The feedback tests in `tests/crm/questionnaire-draft.test.ts` check the messages.

### Templates (P3.5)

- `tests/spec/templates.test.ts` (unit): for every entry of `TEMPLATES` (so a template added in P10 is tested on arrival): id rule, every variant allowed by `sectionVariants` and a component exists for its type, tokens pass `tokensSchema` and `checkContrast`, a large type ratio never with `fluid: false`, fonts listed and loadable, section order uses only types the renderer draws (each once, no footer), the home order holds every slot the AI can write, frozen data. Then `findTemplate` (`custom` and unknown ids give `undefined`), copies of the tokens, `orderSections` (order, stability, unlisted types last, no mutation), the brand over a template (brand colour and fonts win, template owns the rest, template palette when no colour, adjusted colour, no template means defaults, determinism and no shared state), and `starterSpec` with a template (valid, survives `migrateSpec` unchanged, uses the template it is given, deterministic).
- `tests/ai/template.test.ts` (unit, mock only, no AI call): the plan follows the template's order (default and a test-only template with a different order and every variant changed), the spec uses the template's variants and order with the footer last, stores the template id and tokens, stays valid with unique ids, keeps the hero button anchor, `generateSpecFromAnswers` passes the template to both starter and plan, and the rendered site (order in the HTML, every page, the stylesheet with the brand colour, other variants drawn).
- `tests/renderer/questionnaire-site-a11y.test.tsx` (component): axe on every page of questionnaire sites built with the template (bakery as one page and with its own pages, minimal answers), as full documents.
- `tests/renderer/css-contrast.test.ts`: also measures every template's own palette on the surfaces the stylesheets paint.
- `screenshots/sections.spec.ts`, test `template essential`: the home page of the `template-essential` dev site at seven widths (`template-essential-screenshot-<width>-<platform>.png`). The `-darwin` files are committed; the `-linux` files come from the workflow in "Linux screenshot baselines".

### Generation flow (P3.6)

No test makes an AI call: the unit and integration tests use `createMockClaude` and the synthetic fixtures in `tests/fixtures/claude/` (the `section-*.json` ones are single-slot answers for one-section rewrites).

- `tests/ai/section.test.ts` (unit): `planSection`, the one-slot answer schema and prompt (no SEO line), `generateSectionContent` (one call, shorter than the whole site's, repair), and `applySectionContent` (id, variant, media, visibility and anchor kept; a button's target and a service's image kept; contact details kept; no button added; frozen input; refuses a footer or text for another section).
- `tests/crm/generation-state.test.ts` (unit): the reducer (every transition, double start ignored, stale answers ignored, a failed rewrite keeps the site, newer version after a conflict), `retryRequest` for every failure code, and the words (one for every code, plain, no technical terms).
- `tests/crm/generation-run.test.ts` (unit): everything refused before the database or the AI is touched (invalid requests including extra keys such as an organisation, no actor, no key), the server action and the auth seam (everyone is "not signed in" until P5), and `outcomeFor` (each AI and repository error to its code; no message, cause, issue or key ever reaches the outcome or the log).
- `tests/integration/generation.test.ts` (real local database, mock Claude): create (version 1 is the answers, version 2 the text, valid, from the template), the plan's warnings, each of `api_error`, `no_output`, `truncated` and `invalid_output` (version 1 kept, tokens reported, the retry writes the same site and the project has one site), no key (nothing saved), a foreign project; rewrite of the whole site (new version, every earlier version unchanged, colours edited by hand kept, design and source out of the diff), conflict before the AI call (no call), a save by someone else during the call (nothing overwritten, newer version shown, tokens reported), an AI failure leaves the site as it was, no answers, another organisation's site, an unreadable version; rewrite of one section (only its text changes, **id, variant, media and visibility kept, the rest of the spec identical**, one call, history, each of the four kinds, unknown section and a footer refused before any call, a failed rewrite changes nothing).
- `tests/crm/ai-limits.test.ts` (unit, P3.7): the UTC windows to the millisecond (midnight, month end, year end, leap year, a late evening elsewhere), `decideLimit` (under, exactly at, over, 0 as off, which reason wins), the defaults and the estimates. `tests/crm/ai-usage-repository.test.ts` (unit, scripted database): the order of the queries, nothing written when a limit is already reached, the row given back when a race is lost, a foreign key mapped to not found, numbers clamped to the column range, the totals split into organisation and projects.
- `tests/integration/ai-usage.test.ts` (real database, P3.7): the table's columns (no text but `kind`), RLS on and no policies, grants (nothing for `anon` and `authenticated`, no delete for anyone, update by column), the two functions executable by `service_role` only, refused over the API, every constraint (organisation, project, site, project of the site, author, ranges, an unfinished request has used nothing), the trigger (finish once, change nothing else), then the limits counted from the real table: at and under each limit, another organisation not counted, midnight and month boundaries to the millisecond, the rolling hour, one request at a time per site, a dead request, estimates, **several requests at once under a limit of one (at most one passes)**, and the totals per project and organisation (other organisation, other period, cancelled and unfinished requests). Each test uses its own month, moving forward in time, because the windows have no upper bound.
- `tests/integration/generation.test.ts`, "the usage log" and "the limits" (P3.7, an organisation of its own per test): a first write and each rewrite logged against the project and site, an AI failure and a lost race logged with their tokens, a save that fails after the AI answered still logs them, a log that cannot be written changes nothing the person sees, nothing logged for what is refused before the AI; each limit stops the request with its code and no AI call (a first write saves no site), the windows lift at midnight, the first of the month and after an hour, one organisation does not count another, a second request for a site in flight is `busy`.
- `tests/crm/generation-run.test.ts` and `generation-state.test.ts` (P3.7): a limit before a first write touches nothing but the settings and the totals, the organisation's own limits are used, 0 turns the AI off, an unreadable setting fails closed, and "Try again" is offered for `busy` but not for a limit. `tests/crm/generation-flow.test.tsx`: a limit before the first write offers Edit answers and no retry; a limit on a rewrite offers the way back; axe covers every new code.
- `tests/crm/generation-flow.test.tsx` (component): ready, working (focus, no buttons, a double click cannot send twice, the slow-wait message with fake timers), done (version, warnings in the plan's words, sections, the confirmation and Cancel), every failure (plain words, focus, retry sends the same request or "again" on the saved site, a conflict offers the newer version and then rewrites from it, a request that throws says no answer came back and shows none of its text), the questionnaire screen handing the answers over, and **axe on every state and on every failure code**.
- `e2e/questionnaire.spec.ts`: the real server action in the production build answers "You are not signed in" with nobody signed in, keeps the answers and contacts no other host; every preview state at 320, 390 and 1280px has no horizontal scroll, buttons of at least 44px and no axe violations with colour contrast (this found a real one: a button's accessible name must contain its visible text).
- `screenshots/generation.spec.ts`: working, failed three ways, done, done with a warning and the confirmation, at seven widths (`generation-<state>-screenshot-<width>-<platform>.png`). The questionnaire's completion page (`questionnaire-done`) changed too. The `-darwin` files are committed; the `-linux` files come from the workflow in "Linux screenshot baselines".

### Site import confirm step (P7.5)

- `tests/spec/scraped-style.test.ts` (unit): brand colour candidates (none, theme colour only, neutrals skipped, uses added up, ties, limit, bad codes), font category and matching (none, listed, unlisted sans and serif, wrong role, heading over body, determinism), the choice schema, and the tokens (template fallback, generated palette, a too-light brand colour adjusted and passing `checkContrast`).
- `tests/crm/style-confirm.test.tsx` (component, axe): the suggestion, changing the colour (another candidate, the template's, a typed code and a bad one), the fonts offered per role, accept, reset, a site that gave nothing, and the button labels.
- `screenshots/site-import.spec.ts`: `/dev/site-import/<state>` (`suggested`, `adjusted`, `nothing-found`) at every width (3 images x 7 widths), no other host. `-linux` baselines from the workflow only.

### Site import route (P7.10)

- **Unit:** `tests/scrape/extract-schema.test.ts` (the schema accepts what the extraction gives and refuses tampered extracts; `clipExtract` always gives something that passes), `tests/crm/site-import-run.test.ts` (the two steps with a fake `fetch` and resolver, a mock AI and an in-memory store: who may, before any request; the address, robots.txt, a server error, a JavaScript site before any AI call, notes, the size cut; the request checked again, the limits, the order reserve → AI → pictures → save → usage log, an AI failure, the deadline, a failed save removing the pictures, a broken store, a broken log), `tests/crm/site-import-deadline.test.ts`, `tests/crm/site-import-network.test.ts`, `tests/crm/site-import-actions.test.ts` (nobody signed in: nothing read or called; signed in: the person's own client and the organisation's AI are passed), `tests/crm/site-import-report.test.ts` (the route's own failure codes and words).
- **Component:** `tests/crm/site-import-screen.test.tsx` (axe on every state, focus to each new heading, one request at a time, the request sent, both steps' notes, Try Again and Start Again, a server action that throws, Title Case labels).
- **Integration:** `tests/integration/site-import.test.ts` (real database and `media` bucket; admin and assigned team import: version 1 in the project, source, tokens, redirects, pictures served from the bucket under the organisation, usage row finished with the site; an unassigned team member and a client are refused with nothing read, saved or counted; pictures are written with the person's own client, so another organisation's session writes nothing).
- **End to end:** `e2e/site-import.spec.ts` (project `e2e-import`, last in the seeded-organisation chain): the project list's "Import a Site", a private address refused before any request, then `http://fennel.example/` → confirm with a typed brand colour → "The site is imported" → the editor shows the imported text; the database holds one site at version 1 with the source, the colours, the redirects and three pictures, the fake AI got one request and the usage log one `create` row; axe on each screen.
- **The test site:** `e2e/support/fake-site.ts` serves the synthetic bakery on `127.0.0.1:3190`. The port-3100 server has `IMPORT_TEST_SITE_SERVER=http://127.0.0.1:3190` (`playwright.config.ts`), so `importNetwork` (`src/crm/site-import/network.ts`) sends each importer request there with the address it was for in `x-import-test-url`, and resolves every name to one public address. The address guard (P7.8) still checks every address, so the private address in the spec is refused before it reaches the server. The variable is ignored unless it is plain http on this machine, and always at Vercel; never set it on a hosted server.
- **Screenshots:** `/dev/import-screen/<state>` (`address`, `address-error`, `reading`, `confirm-notes`, `failed`, `done`, and P7.11's `again-ready`, `again-failed`, `again-done`) in `screenshots/site-import.spec.ts`, at every width.

### Import Again (P7.11)

- **Unit:** `tests/crm/site-import-again.test.ts` (fake `fetch` and resolver, mocked AI and repositories; the stored site is the bakery as mapped, then changed by the team: brand colour, a picture on the hero, a redirect). Reading: the stored address, who may for the site's project, no AI; a client, not signed in, a site not found, a questionnaire site, no AI, robots.txt and notes as P7.10, a stored address that is private now. Importing: the order get → permission → reserve → AI → save → finish; the tokens, template, source, library and the hero's picture kept; the team's redirect wins and a missing one is added; no picture fetched; usage kind `all` on the site; a bad request, a client, a stale base version (before the AI), a save lost to a race (tokens logged), the site's hourly limit, an AI failure.
- **Component:** `tests/crm/site-import-again-screen.test.tsx` (axe on ready, done and failed; the request sent with the base version; both steps' notes; Try Again re-reads after a failed read and re-sends the write after a conflict). `tests/crm/portal-screens.test.tsx`: "Import Again" only for a URL site.
- **Integration:** `tests/integration/site-import-again.test.ts` (version 1 imported, version 2 by the team; admin and assigned team each save the next version, earlier versions unchanged, the team's colour and redirect kept, one `all` usage row; a stale base version saves nothing; an unassigned team member and a client are refused with nothing read, saved or counted; another organisation gets `site_not_found`).
- **End to end:** the third test of `e2e/site-import.spec.ts`: from the project page's "Import Again" to "The site is imported again"; version 2 saved, version 1 unchanged, design, pictures and redirects kept, one more AI request and an `all` usage row; axe on both screens.

### Every page read (P8.7)

- **Unit:** `tests/ai/scrape-pages.test.ts` with the trades directory of `tests/ai/scrape-helpers.ts` (`DIRECTORY_PAGES`: home, about, two trades, an address made valid, `/home`, FAQ, a page with no text, contact) and its synthetic answer `tests/fixtures/claude/scrape-mapping-directory.json` (keyed by page id under `pages`): the plan (every page kept, kinds' pages, slugs, clashes, reserved addresses, titles, order), the character budget with many pages, the answer schema and prompt, the mapped spec, redirects, a page left empty, rendering, pictures. Import Again: `tests/crm/site-import-again.test.ts` (P8.7b block: the team's work on a page of its own, the stored blog's addresses, a stored redirect that would hide a page; `blogAddresses`, `mergeRedirects`). A test whose reserved address renames a page renames that page's key in the answer (`directoryAnswer`).
- **Integration:** `tests/integration/site-import.test.ts` (the directory saved with every page in the header) and `tests/integration/site-import-again.test.ts` (version 3 of the directory keeps every page and the team's hidden section; versions 1 and 2 unchanged).
- **End to end:** the fourth test of `e2e/site-import.spec.ts` reads `https://northside.example/` from the fake site (`e2e/support/fake-site.ts` serves the directory too); the fake AI switches to the directory's answer with `fakeAi.use(fixture)`. Every page saved, the page with no text reported, redirects, and the editor's preview header links every page.

## Continuous integration (P0.5)

`.github/workflows/ci.yml` runs on pull requests, on pushes to `main`, and by hand. Two jobs run on `ubuntu-24.04`, one after the other:

| Job | Runs |
| --- | --- |
| Static checks and unit tests | typecheck, lint, format check, unit and component tests (axe included). Always runs (except on draft pull requests). |
| Integration, e2e and screenshots (`stack`) | Starts only if the static job is green. One checkout, one install and one `supabase start` (Supabase CLI pinned to the version used locally), then in order: `pnpm test:integration` (RLS included), `pnpm build` once, e2e (`--project="e2e*"`) and the seven screenshot widths (`--project="screenshot-*"`) against that build (`PLAYWRIGHT_SKIP_BUILD`). Not run on pushes to `main`. |

Each part of the `stack` job runs only when the pull request's files can affect it (step "Decide what to run", which diffs `HEAD^1..HEAD` of the merge commit). Anything not on a skip list runs it, and a manual run does everything:

| Part | Skipped when every changed file is in |
| --- | --- |
| Integration | docs and `*.md`, `.githooks/`, `tools/`, `e2e/`, `screenshots/`, `src/sections/`, `src/renderer/` |
| e2e | docs and `*.md`, `.githooks/`, `tools/`, `tests/`, `screenshots/` |
| Screenshots | docs and `*.md`, `.githooks/`, `tools/`, `tests/`, `e2e/`, `supabase/`, `src/ai/`, `src/export/`, `src/scrape/` |

A change to a workflow, `package.json`, the lockfile or any config file is on no skip list, so it runs everything. If you add a folder whose change should not trigger a part, add it to the matching skip list in `ci.yml` and to this table.

**Draft pull requests run nothing.** Push work as a draft; mark it "ready for review" for the real run. A push to `main` (the squash-merge) runs only the static job, because the same tree already passed in full on the pull request.

**Full run on demand** (phase end, or any doubt): `gh workflow run ci.yml --ref <branch>`.

**A red run does not block the merge button.** GitHub branch protection needs a paid plan on a private repo, so it is not used. The rule in `CLAUDE.md` applies: check that every job that ran is green before every squash-merge (`gh pr checks <number>`). A part that was skipped counts as green.

### Staying inside the free plan

For a private repo on the GitHub Free plan the included Actions usage is $12 a month, which is about 2,000 minutes on a standard Linux 2-core runner at $0.006 a minute (the page gives the dollar figure and the rate; the minute count is that division). Artifact storage is 500 MB, shared with Packages. Cache storage is 10 GB per repository, and entries unused for 7 days are removed.

- Ubuntu runners only (macOS and Windows runners cost more per minute and are not used).
- Newer pushes cancel older runs of the same branch (`concurrency`), but a cancelled run still bills the minutes it used: push once when the local checks pass.
- Drafts run nothing; pushes to `main` run only the static job; the browser and database parts run only when the change can affect them (see above). A full run is about 20 billed minutes, a docs-only run about 3.
- Integration and e2e share one job, one install and one Supabase start (the start alone is about 100 seconds).
- pnpm store and Playwright browsers are cached. Only Chromium is installed.
- Artifacts (failure reports, baseline uploads) are kept for 2 days, so they free their share of the 500 MB quickly. Download baselines the same day you generate them.
- The integration job leaves out Supabase containers no test uses (`supabase start -x ...`). If a task needs one (for example realtime), remove it from the list in `ci.yml`.
- Check usage now and then under GitHub, Settings, Billing and licensing, Usage.

What the docs do not say: whether jobs stop or are charged once the included amount runs out with a $0 budget. Keep the spending limit at $0 and watch the usage page. Sources:

- Billing and included amounts: <https://docs.github.com/en/billing/concepts/product-billing/github-actions>
- Cache limit and eviction: <https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching>
- Runner limits: <https://docs.github.com/en/actions/reference/limits>
- Actions used (all MIT-licensed): `actions/checkout`, `actions/setup-node`, `actions/cache`, `actions/upload-artifact`, `pnpm/action-setup`, `supabase/setup-cli`; the Supabase CLI is also MIT (<https://github.com/supabase/setup-cli>, <https://github.com/supabase/cli>)

### Linux screenshot baselines

CI compares screenshots against `-linux` baselines that must be produced on the CI runner image. The workflow `.github/workflows/linux-screenshot-baselines.yml` builds the app, runs the screenshot projects with `--update-snapshots` (all of them, about 8 billed minutes, or one spec with `-f spec=screenshots/<file>.spec.ts`), and uploads the `*-linux.png` files as an artifact. It commits nothing.

1. Run it: `gh workflow run linux-screenshot-baselines.yml --ref <branch>` (add `-f spec=screenshots/<file>.spec.ts` to regenerate one spec only; or the Actions tab, Run workflow). A workflow can only be started this way once it exists on `main`.
2. Download the artifact: `gh run download <run-id> -n linux-screenshot-baselines -D <empty-dir>`.
3. Copy the files into `screenshots/*-snapshots/`, look at every image, and commit them in the pull request that needs them.
4. Repeat after every intended visual change (new section variant, new template). The `-darwin` baselines are updated locally with `pnpm test:screenshots:update`.

## Mocks and recorded fixtures

Both live in `tests/mocks` with their recorded data in `tests/fixtures`.

**Claude API** (`tests/mocks/claude.ts`):

```ts
const claude = createMockClaude([
  new Error("overloaded"),              // first call fails
  loadClaudeFixture("hero-copy"),       // second call succeeds
]);
await claude.messages.create({ ... });
claude.calls;                           // assert on the prompts sent
```

Calls past the end of the script throw, so an unplanned AI call fails the test. Fixtures are JSON in `tests/fixtures/claude/`. A fixture's `response` can hold `text`, `toolUses: [{ name, input }]` (the structured answer is the tool input) and `usage`. The mock's types are the real client's (`src/ai/client.ts`). `hero-copy.json` is the old placeholder. **`site-content-*.json` (P3.3) are synthetic**: written by hand in the shape of a real `tool_use` response, because no API key was available to record one. Replace them with a recording once the owner has a key (see "Recording new fixtures"); the tests that use them check the shape (schema, plan), not the wording. Since P8.6a `site-content-bakery*.json` hold an FAQ and a CTA: they answer the bakery with its own pages, and a one-page plan asks for no CTA, so tests of a one-page bakery keep only the keys their plan asks for (`onlyAskedFor` in `tests/ai/helpers.ts`; the dev site `template-essential` does the same). `section-faq.json` and `section-cta.json` are one-section answers (P3.6). **`scrape-mapping-studio.json` (P8.6b) is synthetic**: the answer for the yoga studio site in `tests/ai/scrape-helpers.ts` (`studioSite`), which has a source for every section type the URL path writes (a gallery page of three pictures since P8.6c; `studioMapped` is it mapped, for the picture import tests). The bakery scrape answers hold a CTA since P8.6b (its contact has a page). **`scrape-mapping-bakery*.json` (P7.3) are synthetic too**: the answer (valid, and deliberately invalid) for the hand-written four-page site in `tests/ai/scrape-helpers.ts`, which the tests turn into a `SiteExtract` with the real `extractSite`. **`scrape-alt-bakery*.json` (P7.4) are synthetic**: alt text (valid, and deliberately invalid) for two pictures of that site. The pictures of the P7.4 tests are synthetic too: `tests/scrape/image-bytes.ts` builds PNG, GIF, JPEG, WebP and AVIF headers byte by byte, and every picture is served by a fake `fetch`; `tests/integration/media-import.test.ts` writes them to the local `media` bucket only.

**Scraper** (`tests/mocks/scraper.ts`):

```ts
const scraper = createMockScraper({
  "https://bakery.example/": loadScraperFixture("bakery-home"),
  "https://blocked.example/": new Error("403"),
});
```

Unknown URLs throw. Fixtures are JSON in `tests/fixtures/scraper/`.

**Recording new fixtures:** do it by hand, once, outside the test run: make the real call in a throwaway script, save the response as a fixture JSON, review it for personal or secret data, and commit it. Tests only ever replay.

The Claude mock imports the `ClaudeClient` types from `src/ai/client.ts` (P3.3), and the scraper mock imports `Scraper` and `ScrapedPage` from `src/scrape` (P7.1), so neither can drift from the real shape.

## Curated fonts (P2.5)

`tests/spec/fonts.test.ts` covers `src/spec/fonts.ts`. It checks the list as data (every family passes the schema's family rule, no duplicate ignoring case and spaces, every family has a category, mood, role and weights, every mood has heading and body families and at least three pairings, every pairing names listed families that suit its role and carry its mood, frozen data), the lookups, the fallback stacks (every family maps to its category's stack, safe characters only) and the request address (exact pinned strings, deterministic, only listed names, a name outside the list or a hostile one throws `RangeError`, and what `uncuratedGoogleFonts` reports is exactly what the address refuses). It also pins that `DEFAULT_TOKENS` and the fixtures' Google fonts are in the list (the one exception is the uploaded font of `valid-restaurant`, named in the test). The fallback stack in the CSS is tested in `tests/renderer/tokens-css.test.ts`. No network: the list was checked against the official `google/fonts` repository by hand on 2026-11-26 and no test calls Google.

## Tokens to CSS (P2.4)

`tests/renderer/tokens-css.test.ts` covers `src/renderer` (`tokensToCss`, the type scale) and the breakpoints in `src/spec`. Reference sizes are worked out by hand in the test (16px at 1.25: 14, 16, 20, 25, 31.25, 39.06, 48.83; the `--text-lg` clamp from the line through (320px, 18px) and (1280px, 20px)). `evaluate()` in the test computes a `clamp(min, rem + vw, max)` at a viewport width from the CSS rules, not from the builder, to check that the body is never under 16px from 280px up, and that every fluid step is non-decreasing, held at its bounds and straight in between. Hostile font names and colours must throw a `RangeError` from the builder (the schema refuses them too). One snapshot (`tests/renderer/__snapshots__/`) pins the whole default stylesheet; when you change the output on purpose, update it with `pnpm exec vitest run -u tests/renderer` and read the diff.

### Save model (P4.7)

- **Unit:** `tests/editor/history.test.ts` (push, undo, redo, a new edit drops redo, merged runs, the limit, no input mutated, no selection or device in it), `drafts.test.ts` (round trip, hostile or invalid stored text, storage that throws, base version, `sameContent`), `save-status.test.ts`, `tests/crm/save-version.test.ts` (request checks before the database, signed-out action).
- **Component with axe:** `tests/editor/save-model.test.tsx` (buttons and `aria-disabled`, focus kept, announcements, shortcuts and native undo in fields, device untouched, save outcomes with a fake host, autosave with fake timers, found drafts: restore, discard, stale, invalid). The draft read cannot be tested through server rendering in jsdom (nested renderer), so the "first render must not clear a waiting draft" rule is a unit test and the e2e.
- **Integration (`pnpm db:start`):** `tests/integration/save-version.test.ts` (version 2 with summary and author, stale base refused with nothing written, a race, invalid spec, another site's spec, another organisation). Drafts have no table, so no RLS tests.
- **e2e (`e2e-editor`):** undo, redo, shortcuts, a draft kept across reload and restored, summary required, version 2 in the database, a stale save refused, the fixture unable to save. **Screenshots:** `save-unsaved`, `save-undone`.

### Version history (P4.8)

- `tests/editor/version-history.test.tsx`: the panel with a fake `HistoryHost` (unavailable on the fixture, lazy read, list, paging, diff in words, confirm and cancel, restore adopts the new version, unsaved work kept and brought back by Undo, refusals, axe in four states). The panel has no `role="status"`, so `getByRole("status")` stays the shell's live region.
- **Form provider extras (P9.11):** `tests/spec/schema.test.ts` (a form with and without `hiddenFields`/`honeypot`; bad names, too many, long values, clashes with visible fields and with each other), `tests/sections/contact.test.tsx` (hidden inputs, the trap's attributes and axe, both sent by `fetch`, nothing added without extras), `tests/export/forms.test.ts` (the exported page carries them and still passes the forms check; the README section names each provider's field).
- `tests/editor/diff-words.test.ts`: pure, from real transforms on a fixture.
- `tests/crm/version-history.test.ts`: request validation and signed-out actions (database untouched).
- `tests/integration/version-history.test.ts`: paging with `before`, the diff pair, restore (new row, history untouched), the stale-`baseVersion` refusal, another organisation.
- e2e (`e2e-editor`): list, diff, unsaved work + restore + Undo, database count, stale restore refused. Screenshots: only the fixture's "unavailable" state (`editor-history-unavailable`); stored states have real dates and cannot be pixel-stable.

### Navigation and search (P4.9)

- `tests/editor/seo-transforms.test.ts`: pure edits (add, remove, move, relabel, retarget a link; site SEO; page override set, cleared, removed). Every result parses, the input is never changed, refusals carry a reason (bad address, unknown page, image not in the library or a video).
- `tests/editor/navigation-seo.test.tsx`: both panels as a person uses them: labelled fields, targets are the site's pages only, refused text stays in the field with the error tied to it, focus follows a moved link, `aria-disabled` ends, one undo step, advice for long text, and the preview's `<title>` equals `pageHead` of the edited spec. axe on both. No `role="status"` in the panels.
- e2e (`e2e-editor`): edit a link and a page's SEO, preview follows, save a version, count in the database, reload. Screenshots: `editor-navigation-edited`, `editor-seo-edited` (Contact page, fixture).


### Concurrency guard (P4.10)

- `tests/editor/merge.test.ts`: the three-way merge. Non-overlapping edits merge (copy, fields of one section, sections added or reordered, a section moved by one and edited by the other, page SEO, design tokens, media); clashes are listed in words (same field, removed vs edited, both moved to different pages, page order, removed page vs changed, a navigation list edited on both sides). Every result is parsed with `siteSpecSchema`, the input is never changed, nothing throws.
- `tests/editor/newer-version.test.tsx`: detection on window focus and on the timer (fake timers), one announcement in the one `role="status"`, what changed in words, load / combine / keep editing, a blocked merge (`aria-disabled`, nothing changes), focus moved by an effect to Undo, a refused save brings the message back and still sends `baseVersion`, the fixture and a host without `latest` say unavailable and do not fail, an older draft offers Combine (and only Discard where the history cannot be read). Axe runs on the warning and on the blocked state.
- `tests/integration/latest-version.test.ts` (`pnpm db:start`): the host's version read, a stale save refused with nothing written, another organisation's site is `not-found`.
- e2e (`e2e-editor`): two browser contexts on one stored site: the second is warned after the first saves; non-overlapping changes combine and save as a new version; overlapping ones are blocked in words and the stale save is refused. Note: Playwright treats `aria-disabled` as not enabled, so the test clicks the blocked button with `force: true`. These tests run after the P4.9 test and use the site's current version count, not a fixed number.
- Screenshots: no new shot (the warning needs a stored site and real dates). The history panel's "unavailable" text is longer, so every `editor-*` baseline was regenerated.

## Edit answers (P4.11)

- Component (`tests/crm/edit-answers-screen.test.tsx`): the form opens with the stored answers; a site with none gets words and no form; validation errors tied to fields; save sends `baseVersion` and the answers; announcements and focus by effect; a rewrite is offered but never called until pressed, whole-site behind the confirmation; conflict keeps what was typed and loads the newest only on request; each failure in words; a throwing host; a double press; no host says "unavailable"; axe on each state. `generate` and the host are fakes: no AI.
- Integration (`tests/integration/edit-answers.test.ts`): read, save as the next version with only `source` changed, stale save refused with nothing written, invalid answers, URL/legacy sites, another organisation `not-found`. `tests/integration/edit-answers-permissions.test.ts` (X.3a) has who may read and who may save, for every role.
- e2e (`e2e-answers`, runs after `e2e-editor`): URL site has no form; edit, save, version 2 in the database with pages unchanged; a stale save from a second tab is refused; a visitor is sent to sign-in. Screenshots: `edit-answers-form|none|unavailable` at seven widths.

## Keeping the team's work across a rewrite (P4.12)

- Unit (`tests/ai/carry-over.test.ts`): media, visibility, variant and anchor kept; a hero button's target; a slot that moved; an id with nothing to take its place; hand-added sections (position, never after the footer, page gone, link to a missing page, own pictures and hidden state); always a valid spec for every page combination, inputs untouched; the words of the list; the planned layout equals the layout `applyContent` makes. The "new" text is the recorded fixture: no AI.
- Component with axe (`tests/crm/generation-flow.test.tsx`): the confirmation with the three lists, focus, no extra live region, an empty group left out.
- Integration (`tests/integration/generation.test.ts`): a rewrite of a stored site keeps the team's work; the mock Claude gets exactly one call.
- e2e (`e2e-keep-work`, after `e2e-answers`): edit answers, save (the fake AI got no request), the confirmation lists this site's work, write again (one request), version 4 holds the new text and the team's work. Screenshots: `generation-confirm-all-team-work` at seven widths.

- **Client portal (P6.1):** `tests/integration/portal.test.ts` (the projects each role may see, the latest version and the history newest first, an older version and a missing one, a project with no site, every refusal as "not found" including another organisation and an unassigned team member, a site id of another project ignored, archived sites and projects hidden), `tests/crm/portal-screens.test.tsx` (the list and the project screen with axe, read only: no button, the frame sandbox, version links keep the page, a link inside the frame changes the page and no other link leaves, hidden sections left out), `e2e/review.spec.ts` (a client in a browser with axe: the list, the preview, the versions, an older one, another project refused, a client with none, a visitor sent to sign-in; nothing written) and `screenshots/portal.spec.ts` (list, empty list, project, older version, no site, refusal; seven widths).

- **Review comments (P6.2):** `tests/integration/review-comments.test.ts` (the functions for every role plus another organisation and an unassigned team member and client: section and point, page from the spec, refusals leave no row; replies one level; resolve and reopen; and the policies and triggers with real sign-ins: anonymous, reads, inserts as oneself only, forged author, resolve as oneself, nothing but resolving changes, nobody deletes including the server and the owner), `tests/crm/review-comments-panel.test.tsx` (form payloads, refusals, threads, resolve, reply, axe), `tests/crm/portal-preview-dom.test.tsx` (click to section and point on a real rendered page, pins, outline), `tests/crm/review-actions.test.ts` (actions refuse a visitor), `e2e/review.spec.ts` (client and team in a browser with axe) and the review states in `screenshots/portal.spec.ts`.

- **Project notes (P6.3):** `tests/integration/project-notes.test.ts` (every role writes and reads, newest first, with the author's role; refusals leave no row; not on the project, another organisation; policies with real sign-ins: anonymous, reads, inserts as oneself, forged author, append-only for every role, the server key and the owner), `tests/crm/review-notes-panel.test.tsx` (axe, payload, refusal), `tests/crm/review-actions.test.ts`, `e2e/review.spec.ts` and the notes states in `screenshots/portal.spec.ts`.

- **Review states (P6.4):** `tests/integration/review-states.test.ts` (the walk: ask, ask twice, stale version, changes need a note, answer closes the request, ask again, approve, final; the whole history with roles and notes; a new version starts over; malformed requests; the trigger refuses the server key's own writes; policies with real sign-ins; append-only), `tests/crm/review-status-panel.test.tsx` (each state, each role, refusals as words, axe), `e2e/review.spec.ts` (the whole flow between a team member and a client in a browser, with axe) and the state screens in `screenshots/portal.spec.ts`.

## Export zip and export access (P9.8a)

- **`tests/export/zip.test.ts` (unit):** the zip of studio, restaurant and the blog fixture: layout (`README.md`, `site/`, `data/`, none of the spec in `site/`), read back with `unzipSync`, deterministic bytes, unsafe and repeated paths refused, file names.
- **`tests/integration/export-events.test.ts` (needs `pnpm db:start`):** `ReviewFixture` people through the repository functions and with real sessions: who may export, ask, open, close, decline, fulfil; the audit rows; the trigger against the server key; the policies for administrator, team, client, an unassigned client and another organisation's administrator; append-only. `SiteFixtures.cleanup()` removes `export_events` through the same test-only door as `review_events`.

## Export screen and routes (P9.8b)

- **`tests/crm/export-panel.test.tsx` (component, axe):** the panel in every role and state; every button label Title Case; the large warning, form problems and failures.
- **`tests/integration/export-build.test.ts`, `export-download.test.ts` (need `pnpm db:start`):** `buildSiteExport`, `checkSiteExport` and `downloadSiteExport` for every role with a fake media fetcher; the audit row and the zip's paths.
- **`e2e/export.spec.ts` (project `e2e-export`, last of the seeded-organisation chain):** the real routes with real sign-ins. A tiny server on `127.0.0.1:3191` answers every media request; the test server has `EXPORT_TEST_MEDIA_ORIGIN` pointing at it (`playwright.config.ts`, `src/crm/export/origin.ts`; ignored unless plain http on this machine, and always at Vercel; never set it on a hosted server). The fixture's pictures are moved from the `.example` host to `/media/` paths so nothing leaves this machine. `removeTestOrganisation` clears `export_events` through the same test-only door as `review_events`.
- **`e2e/export-static.spec.ts` (project `e2e`, needs no database):** P9.9. Builds an export package from a fixture, zips and unzips it, serves `site/` with `e2e/support/static-server.ts` (Node `http`, reads Netlify's `_redirects`) and records every request Chromium makes on every page. Fails on any host that is not the static server, a form endpoint, a redirect target or an online video (Google's font hosts are not allowed since P9.10); also checks that the fonts are requested from the site's `fonts/` folder, every `@font-face` file resolves with `font/woff2` and the browser loads it (a real woff2 fixture, `tests/fixtures/fonts/test-font.woff2`, comes back from `mockFontFetcher`), each family has its OFL text, pictures, 301 redirects and one form post. Run: `pnpm exec playwright test e2e/export-static.spec.ts --project=e2e`.
- **Fonts in the export (P9.10):** no test calls Google or GitHub (the network guard would stop it). `tests/helpers/font-fetcher.ts` is the `FontFetcher` mock: Google-style CSS (a `latin` and a `latin-ext` face per weight on `fonts.gstatic.com`), `wOF2` bytes, an OFL text with a copyright line, a call log, and switches to fail one step (`failOn`) or to share one file between weights. Unit: `tests/export/fonts.test.ts` (families chosen, the CSS grammar and hostile replies, files, naming, licences, determinism, every failure), `tests/export/fonts-fetch.test.ts` (the adapter with a fake `fetch`: fixed addresses, redirects refused, the pinned licence address), `tests/export/fonts-package.test.ts` (package, `site.css`, size, zip). Any test that builds a package passes `fontFetcher: mockFontFetcher()`. Integration: `export-build` and `export-download` check the `fonts` outcome.
- **`screenshots/export.spec.ts`:** `/dev/export/<state>` (nine states) at the seven widths, no horizontal page scroll. The `-linux` baselines come from the workflow, never a local run.

## DESIGN.md import (P10.4)

- Component: `tests/editor/design-md-panel.test.tsx` checks the report, hostile text, oversized input, accessibility, undo and a version save. `tests/editor/rights.test.tsx` checks that design rights gate the file input.
- Browser: `e2e/design-md.spec.ts` exercises an upload and an unbroken hostile value at 320px. `screenshots/design-md.spec.ts` captures the report at each width.
