# Webdesigner CRM

A modular website builder CRM that generates a tailored marketing site in minutes, either from an existing URL (AI scrape) or from a short questionnaire. The team refines and maintains each site, clients review and leave feedback, and clients can export everything when they leave.

Full detail: `docs/project-brief.md`

## Stack

- Next.js (TypeScript): CRM, editor and site renderer in one codebase
- Supabase: Postgres, auth, storage
- Vercel: hosting. Production deploys only with `pnpm run deploy` (no deploy on push, no CI)
- Claude API: maps scraped content and questionnaire answers into the spec
- Playwright or Firecrawl: URL scraping
- Resend or Postmark: transactional email
- Cloudflare Turnstile or hCaptcha: spam protection

## Core principles

1. **The site spec is the single source of truth.** One JSON document holds all content, section order, media references and design tokens. The URL scraper, questionnaire, templates and DESIGN.md only fill or style the spec.
2. **An exported site must run without our servers.** Anything that runs on our servers needs a documented swap on export (for example, forms switch to Web3Forms).
3. **Design is constrained by tokens.** Never hard-code colours, fonts or spacing in components.
4. **Every change to a spec is versioned.**

## Cost rule: free only

This project has no budget. Never propose, set up or depend on anything that costs money, now or later.

- Only offer free solutions: open-source tools, or services whose free tier covers this project's real usage. Do not offer paid plans, paid upgrades or "free trials" that turn into charges.
- **Check before offering.** Before recommending any tool, service, plan or setting, confirm from the vendor's current official documentation that it is free for this project's situation (for example, the repo is private, one maintainer, expected usage). Name the limits that matter and link the source. If it can't be confirmed, say so instead of guessing.
- If the only good option costs money, say so plainly and give the best free alternative, including what it gives up.
- Prefer free options that don't lock us in, so nothing forces a paid upgrade later.
- Ask before creating any external account or project, even a free one.

## Folder conventions

Code lives in `src/`. Each folder has a short `README.md` saying what belongs there and what must not. Read it before adding code to a folder.

| Folder              | Holds                                                          | Must not import from                                                              |
| ------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `src/lib`           | Shared application UI utilities (the shadcn class-name helper) | — (by convention, `spec`, `sections`, `renderer`, `export` do not use it)         |
| `src/hooks`         | Shared React hooks for the application UI                      | — (same convention)                                                               |
| `src/spec`          | Zod schemas, inferred types, migrations, diffing               | any other `src/` folder                                                           |
| `src/sections`      | Section components and variants (tokens only)                  | `renderer`, `editor`, `crm`, `ai`, `export`, `scrape`, `components/ui`            |
| `src/renderer`      | Spec → pages → sections; renders statically                    | `editor`, `crm`, `ai`, `export`, `scrape`, `components/ui`                        |
| `src/components/ui` | Shared CRM and editor UI primitives                            | (no limit yet)                                                                    |
| `src/editor`        | Editing UI, history, live preview                              | (no limit yet)                                                                    |
| `src/crm`           | Organisations, companies, roles, review, Supabase data access  | (no limit yet)                                                                    |
| `src/ai`            | Claude API calls, prompts, output repair                       | `sections`, `renderer`, `editor`, `crm`, `export`, `components/ui`                |
| `src/export`        | Static site and data export, form swaps                        | `editor`, `crm`, `ai`, `scrape`, `components/ui`                                  |
| `src/monitoring`    | Error reports from our servers: scrubbing, the adapter (X.2)   | any other `src/` folder; `spec`, `sections`, `renderer`, `export` never import it |
| `src/scrape`        | Reading an existing site: fetch, parse, robots.txt, limits     | `sections`, `renderer`, `editor`, `crm`, `ai`, `export`, `components/ui`          |

- The boundaries are enforced by ESLint (`importBoundaries` in `eslint.config.mjs`) and tested in `tests/lint/`. Everything an export needs (`spec`, `sections`, `renderer`) never depends on our servers.
- The lint rule matches the `@/` alias and climbing relative paths (`../crm`). It does not resolve other import forms.
- To change a boundary, change `importBoundaries`, the test and this table together, and say why in the commit.
- `src/app` (routes), `src/pages` (Pages Router API routes for the export, which must import `react-dom/server`; see its `README.md`) and `src/types` (generated types) are outside this table and may import from any folder.
- A new top-level folder in `src/` needs a `README.md` and an entry here.

## Coding rules

- TypeScript strict mode. No `any` without a comment explaining why.
- Validate the spec with a Zod schema at every boundary (API input, DB read/write, AI output, import/export).
- Section components are mobile-first, use only design tokens, and meet WCAG 2.2 AA.
- **The app's own UI (CRM, editor, client portal) is built from the shadcn components in `src/components/ui` and Tailwind classes.** Do not add a `.module.css` file: three layout files stay (`auth`, `portal`, `editor`), and `tests/lint/old-css.test.ts` fails on a new module file, a class nobody reads or a `--crm-*` token nothing reads. The `--crm-*` tokens that remain are for widths, heights and status colours; they belong to the app and never to a site. Sections and the exported site never import from `src/components/ui`.
- **Button and link-button labels use Title Case:** capitalise every main word, keep short connecting words lowercase (in, on, of, to, for, and, a, the, with, at, by, from), and always capitalise the first word. For example "New Site", "Request Changes", "Sign Out", "Back to Projects". This covers every `<button>` and every link styled or used as a button, in the CRM, the editor and the client portal. Put labels in the folder's strings file, and test the label text. It does not apply to headings, body text or the exported site's own content.
- Access control is enforced with Supabase row-level security, not only in the UI.
- Clients can never delete content.
- Never commit secrets. Use `.env` files and keep `.env` in `.gitignore`.
- Small commits with clear messages. Work in the order of the build order in the brief (section 8).

## Finish the current task before moving on

Owner instruction, 2026-12-25: carry each authorized task through to completion. Investigate and fix errors, failed checks, missing coverage and unmet requirements at every level; do not treat a passing subset as completion. Do not tick or merge an incomplete task or offer the next-task prompt until the current task is fully complete. If a required process step was missed, record it honestly and correct what can be corrected; never imply that later tests ran before implementation. Stop only for the owner-only decisions or other explicit stop conditions stated in the current instructions.

## X.38 Phase 3: deploy counter (owner, 2027-01-02)

Every deploy that runs counts as one, whatever it contained. The count starts at the `ed0e3fe3` line in `.vercel/deployments.log` (that line is deploy 1). A launchd job on the owner's Mac (`~/Library/LaunchAgents/com.antonio.x38-counter.plist`, script in `~/.claude/x38-counter/`) counts hourly. At 5 it sends a macOS notification, writes the Phase 3 prompt to `~/phase3-prompt.md` and removes itself. The owner then pastes that prompt into a new chat.

When asked, count the log the same way and report it. If the count is 5 or more in a session and the owner has not yet run Phase 3, tell them and offer the prompt. Do not start Phase 3 work before the owner pastes it. Remove this section when 3.2 is decided.

## Task tracking

The task list is `docs/tasks.md`. It follows the brief's build order.

- Before starting work, find the task in `docs/tasks.md` and work on it in order.
- When a task meets the definition of done below, tick its checkbox (`- [ ]` → `- [x]`) in the same branch and pull request as the work. Put the task ID in the commit message (for example `feat(P1.2): section content schemas`).
- Never tick a task whose tests are missing or failing. If a task is only partly done, leave it unticked and add a short note under it saying what's left.
- If work turns up a new task, add it to the right phase in `docs/tasks.md` instead of doing it silently.
- When every task in a phase is ticked, check the phase's "Done when" line before starting the next phase.
- **Next-task prompt (owner, 2026-12-15):** after **every** merge, without being asked, end the reply with a ready-to-paste prompt (one code block) for the next unticked task, built from the files and not from memory: files to read first; the task and a suggested branch name; context (what was just merged, with PR number and commit, and decisions later tasks must keep); scope boundaries; tests; the machine rules. This includes change requests, fixes and tasks outside a phase. At the end of a phase it is the prompt for the next phase's first task. When running a whole phase in one session, give it once, in the final report.

## Change requests: do it, show it, wait

When the owner asks for a change (a colour, a layout, a field, a wording), make it straight away and say it is done. Run only the scoped checks for the files changed (see "Scoped test runs"). Make sure the owner can look at it locally (dev server on port 3000, local stack up).

Then **stop and wait**. Do not push, open a pull request, merge or deploy until the owner says the change is right and the task can close. More changes may come first; do each the same way. After the owner's go-ahead, do the whole close-out in one pass: commit, one pull request, the checks under "Scoped test runs", squash-merge, `pnpm run deploy`. This overrides the standing authorisation below for the push, pull request, merge and deploy steps, until the owner has approved the change.

## Branching and pull requests

- **One branch per task.** Group several tasks in one branch only when they're small, closely related and tested together. One pull request should be reviewable in about 15 minutes.
- **Never commit code straight to `main`.** Always branch from an up-to-date `main`.
- **Branch names:** task ID plus a short description, in lowercase with hyphens. For example `p1.2-section-schemas`, or `p0.3-p0.4-supabase-rls` for a group.
- **Pull requests:** the title starts with the task ID or IDs (for example `P1.2: Section content schemas`). The body lists the tasks covered, what was tested, and anything left for later. The pull request includes the ticked checkboxes in `docs/tasks.md`.
- **Merging:** there is no CI. Merge only when the definition of done is met and the local checks under "Scoped test runs" have passed on the branch. Merging deploys nothing. Squash-merge, so each task is one commit on `main`. Delete the branch after merging.
- **Phase complete:** when a phase's "Done when" check passes, tag `main` (for example `phase-1-done`) and push the tag.
- **No branch protection.** `main` changes through a pull request by convention only. The local guard `.githooks/pre-push` rejects a push to `main` (enable once per clone with `git config core.hooksPath .githooks`; it replaces the global hooks folder, so `.githooks/post-merge` calls the global `post-merge` hook). Do not use `--no-verify` to get past it.
- **Vercel:** the Hobby plan is for non-commercial use. The owner accepts this for now and will upgrade if the project is commercialised. Don't raise it again.

## Repository, GitHub and deploying (decided 2026-12-17)

The repo is `eagt/CRM-Webdesigner-v2` (the old `CRM-Webdesigner` is a private archive: never push to it). It is private, on the GitHub Free plan, with **no CI**. Never wait for checks on a pull request: there are none. Never change the repo's visibility; that is the owner's.

- **The only way to deploy production is `pnpm run deploy`**, from a clean `main` that equals `origin/main`. It tests a fresh copy of that commit on this machine and deploys it only if everything passes. `pnpm run deploy -- --check` runs the same checks on the current commit and deploys nothing. Details: `docs/deployment.md`.
- **Nothing to deploy, and reuse (X.37, owner-approved 2027-01-02).** The command deploys nothing when only `docs/`, `tests/`, `e2e/`, `screenshots/` or root `.md` files differ from the last version that went live (`--redeploy` deploys anyway, for example after changing a Vercel environment variable). It reuses a passed full check for exactly the same files (same Node, under 24 hours; `--full` ignores it). Every version that goes live has still passed the full check, and any doubt runs it. Do not run `pnpm run deploy` after a docs-only or tests-only merge. Bring the branch up to date with `main` before `pnpm run deploy -- --check`, so the check carries over to the deploy. Details: `docs/deployment.md`.
- Never deploy another way (`vercel deploy`, `vercel --prod`, `vercel redeploy`, the dashboard's Redeploy, turning Git deployments back on): each bypasses the checks. If the command fails, fix the cause. Never edit or skip its checks to get a deploy out.
- After a task is merged, deploy it with the command. If the deploy step itself fails, it may or may not be live: check Vercel before doing anything else.
- The command applies no migrations. Apply them first (see below).
- GitHub Actions runs one thing, the Supabase keep-alive. Do not add workflows: private repos have a small free allowance. The email outbox timer is a `pg_cron` job in the database.
- **Standing authorisation (owner, 2026-11-29, updated 2026-12-17):** without asking each time, push branches and tags (phase tags once the phase's "Done when" check passes on `main`), open pull requests, squash-merge them after the local checks, delete their branches, run `pnpm run deploy`, and push migrations to the hosted Supabase project with the Supabase CLI (it is logged in and linked on this machine; check `supabase migration list --linked`, apply with `supabase db push`, regenerate types and keep local and remote in step). Stop and ask only for what only the owner can do: a new external account or project, anything that costs money, secrets and keys, changing the repo's visibility, and settings in a vendor dashboard that no tool here can reach.
- **"Commit and push" means ship, in one go (owner, 2026-12-18).** When the owner says "commit and push" about a change that is ready, do the whole close-out in one run without asking again: branch from `main`, commit, push, open a pull request, run the scoped checks and, where the diff needs it, `pnpm run deploy -- --check`, apply pending hosted migrations before the merge (so the code never runs without its schema), squash-merge, run `pnpm run deploy` from a clean `main`, check that the live address returns HTTP 200, and reply with that address. Do not ask for a second "OK". The approval covers only the named change. Stop and ask before any migration that drops or rewrites data, or when a check fails.
- **Two checks after every hosted migration (owner, 2026-12-18).** (1) `supabase db push --linked --dry-run` must report "up to date" with no migration listed. (2) Run the migration's own read-only check query with `supabase db query --linked`. Each pull request names its check query. The result must match what the migration should create. If either check fails, stop and report; do not deploy until the owner decides.
- The history was rewritten before the move (author email is the GitHub noreply address). Keep it so: no real email, secret or hosted project ref in any commit.

## Working through a phase on my own

When asked to run a phase, do all its tasks in order in one session, without stopping between them, and **start each task fresh**: re-read this file, the task's entry in `docs/tasks.md`, the READMEs of the folders it touches and `docs/local-work-log.md`; branch from an up-to-date `main`; run `pnpm test:all` on `main` first (red: fix that first and say so in the log). Nothing is carried in memory between tasks except what is written in the repo.

Each task: branch, build with tests, scoped local checks, pull request, squash-merge, delete the branch, tick the task in the same pull request. Then the next task. Run `pnpm run deploy` once the work that should go live is merged.

**When blocked, take the best professional route, never a fake one:**

- Choose the sensible default, say why under the task's "Decisions", and carry on. Do not ask.
- If only the owner can unblock it (a new account or project, money, a secret or key, a visibility change, a vendor-dashboard setting no tool here reaches): build everything that needs none of that, behind a seam (an interface plus a free local adapter, mocks in tests), tick only what is verified, write a "Left (owner)" line on the task, add it to a "Waiting for the owner" list in `docs/local-work-log.md`, and continue with the next task that does not depend on it. Never write that something works that was not run.
- Migrations: write them additive and backward compatible (the running site must keep working before and after). Test locally (`pnpm db:reset`, integration tests, RLS for every role). Before deploying code that needs the new schema, apply it to the hosted project (`supabase migration list --linked`, `supabase db push`, check the list again). `pnpm run deploy` does not do this. Regenerate the types (`pnpm db:types`).
- Never skip, loosen or delete a test to get green. Read failures instead of re-running.
- A task that adds a new dependency, service or setting: check the vendor's current official documentation that it is free for this project first (see "Cost rule").

**Stop only when:** the phase's tasks are all done or all remaining ones wait for the owner; `pnpm test:all` or the deploy checks fail twice on a cause that cannot be found; or something would cost money, expose a secret or change visibility. Then: run the phase's "Done when" check and the full suite on `main`, push the phase tag if it passes, and report in this order: what was merged (PR numbers), what the owner must do (a short numbered list, only real actions), what is verified and what is not, and the prompt for the next phase.

## Testing (required for every task)

**Test-driven development, always.** This includes change requests and bug fixes. Order: (1) write the failing test, (2) run it and confirm it fails for the right reason, (3) write the code, (4) run it and confirm it passes. Never write the code first. When presenting a plan, list the tests before the code.

Tests are part of every task, not a separate phase. A task is done only when:

1. **Tests exist for the new behaviour.** Use the right level:
   - Unit tests (Vitest) for logic: schemas, migrations, token and palette maths, contrast checks, diffing, AI output parsing.
   - Integration tests for anything that touches the database or storage: repository functions, version history, and **RLS policies** (every role, plus cross-organisation access).
   - Component tests plus **axe accessibility checks** for every section component and editor UI.
   - **Screenshot tests** (Playwright) at 320, 360, 390, 430, 768, 1024 and 1280px for every section variant and template.
   - End-to-end tests (Playwright) for each user flow when a phase completes it (questionnaire → site, edit → version, review, export, publish).
2. **Bugs get a test.** Every bug fix comes with a test that fails before the fix and passes after it.
3. **The scoped local checks pass** (see "Scoped test runs" below). The full suite runs in `pnpm run deploy` and must be green before anything goes live.
4. **`pnpm run deploy -- --check` is green** on the branch when the change touches shared code (see below). For other changes, the deploy's own run is the full run.
5. **AI calls are not hit in tests.** Use recorded fixtures or mocks for the Claude API and the scraper, so tests are repeatable and free.
6. **Tests are never deleted or skipped to make the suite pass.** If a test is wrong, fix it and explain why in the commit message.

## Scoped test runs (saves time and tokens, never weakens the gate)

`pnpm run deploy` runs the **full suite on a fresh copy of `main`** before every production deploy and is the final gate. Runs while working are scoped to the change.

**While working and before each commit, always run:** `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, plus the tests for what changed:

- Unit/component: `pnpm exec vitest run --project unit --project component --changed origin/main`. This covers new and edited files across the whole branch (committed or not) and the tests that import them. Always also run the new test files for the task by path, so new tests are never skipped.
- Integration: only if the diff touches `supabase/`, `src/crm`, `src/spec` persistence or RLS. Then run the affected integration files.
- Screenshots and e2e: only if the diff touches `src/sections`, `src/renderer`, `src/editor`, design tokens, global CSS or `src/app` UI. Run just the affected specs (`pnpm exec playwright test <file>`), not the whole set.
- Never run screenshots or e2e for docs, schema-only, AI-prompt or pure-logic changes.

**Run the full suite with `pnpm run deploy -- --check` (on a branch up to date with `main`, from a clean working folder, so the deploy after the merge reuses it) before merging when the diff touches shared code** (it uses a throwaway database; `pnpm test:all` resets the owner's dev database): `src/spec` schemas or types, design tokens, shared layout or global CSS, `package.json`/lockfile, config files (ESLint, Vitest, Playwright, tsconfig, Next), `supabase/migrations`, or `tools/deploy`. Also run it before closing the last task of a phase.

**Merge gate:** squash-merge only when the checks above have passed. A scoped run never replaces the full run in `pnpm run deploy`. If the deploy checks fail on something the scoped run skipped, fix it, and add that path to the full-suite list above.

**Token hygiene:** run tests with quiet output (for example `--reporter=dot` or `2>&1 | tail -40`), read only failures, and don't re-run a passing suite unless code changed. Never re-run screenshot suites to "double check" unchanged UI. Update baselines only for files the task changed.

**Phase end:** before tagging a phase, run `pnpm run deploy -- --check` on `main`, which includes e2e for the phase's user flows. Screenshot baselines are macOS only (`-darwin`).

## Local testing for the owner

When the owner is going to test a change by hand, set up the local stack without being asked, in this order: Docker running, `pnpm db:start` if not up, Mailpit container `mailpit-crm` running (`docker run -d --name mailpit-crm --restart unless-stopped -p 1025:1025 -p 8025:8025 axllent/mailpit` if missing), `pnpm db:dev-setup` (always, after any `pnpm db:reset`), then `pnpm dev` if port 3000 is free. Check that `.env.local` points at the local database before anything else. Then say the address and the sign-in (`admin@local.test`). Test on local before pushing or opening a pull request for a change the owner wants to try.

## Manual test instructions

When the owner asks how to test or use something by hand, give numbered steps that assume no prior knowledge. For each step, say exactly what to do: which terminal or browser, which folder, the exact command or address to type, the exact value for each field (email, password), the button to click, and what the owner should see afterwards. Never write "if you already did X" or "skip if running". Give the full sequence every time, and say what to do if a step fails. Give the sign-in address (`http://localhost:3000/sign-in`) and the credentials (`admin@local.test` / `1234567890`), not just the home address, which shows only a heading. Keep each step to one action.

## Commands

```
install:        pnpm install
dev:            pnpm dev
build:          pnpm build
typecheck:      pnpm typecheck
lint:           pnpm lint           (ESLint, then the section style check in tools/design-lint)
format:         pnpm format         (check only: pnpm format:check)
test:           pnpm test           (Vitest unit + component tests, with axe; watch mode: pnpm test:watch)
integration:    pnpm test:integration   (needs `pnpm db:start`; resets this project's local database first)
e2e:            pnpm test:e2e       (Playwright; builds and serves the app on port 3100)
screenshots:    pnpm test:screenshots   (Playwright at 320/360/390/430/768/1024/1280px; update baselines: pnpm test:screenshots:update)
full suite:     pnpm test:all       (typecheck, lint, format check, all tests; slow. See "Scoped test runs" for when to run it locally)
deploy:         pnpm run deploy     (production; checks a fresh copy of main first, unless a saved pass for the same files exists; nothing to deploy for docs/tests-only changes. Checks only: pnpm run deploy -- --check. Also --full, --redeploy)
backup:         pnpm run backup    (hosted database and files to BACKUP_DIR, outside the repo; --list, --restore-test. Daily by launchd. See docs/deployment.md)
db:start:       pnpm db:start       (local Supabase in Docker; needs Docker running)
db:stop:        pnpm db:stop
db:status:      pnpm db:status      (prints the local URLs and keys for .env.local)
db:reset:       pnpm db:reset       (re-applies supabase/migrations, then supabase/seed.sql)
db:dev-setup:   pnpm db:dev-setup   (local only, safe to repeat: admin@local.test, one company with one sample site ("First site", only when the company has none), email sender, Ollama AI service; run after db:reset; refuses a non-local .env.local)
db:types:       pnpm db:types       (regenerates src/types/database.types.ts; run after every migration)
```

Local Supabase uses ports 54620 to 54629, so it can run beside other Supabase projects. Studio (dashboard) is on at http://127.0.0.1:54623. Analytics (log viewer) is off in `supabase/config.toml` because it needs a lot of memory and nothing uses it. If `pnpm db:start` times out on Studio while several other Supabase stacks are running, stop the other stacks or set `[studio] enabled = false`.

How the test kinds work, RLS helpers, mocks and fixtures: `docs/testing.md`.

Requires Node `^22.12 || ^24 || >=26` and pnpm 11.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:

- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- **Docs (owner-approved plan, 2026-12-18):** git hooks refresh only code, because reading docs needs an AI pass. When the owner approves a commit and `docs/`, a README or `CLAUDE.md` changed, run `/graphify . --update` before committing. The scope (`src/` and `docs/` only, no tests) comes from `.graphifyignore`; do not scan a sub-folder by hand.
- `graphify-out/` is local and ignored by git. A fresh clone builds its own graph with `/graphify .`.
- The hooks (`.githooks/post-commit`, `post-checkout`, `pre-push`) run only after `git config core.hooksPath .githooks`. They never block a commit or push.
