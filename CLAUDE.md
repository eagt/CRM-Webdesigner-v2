# Webdesigner CRM

A modular website builder CRM that generates a tailored marketing site in minutes, either from an existing URL (AI scrape) or from a short questionnaire. The team refines and maintains each site, clients review and leave feedback, and clients can export everything when they leave.

Full detail: `docs/project-brief.md`

## Stack

- Next.js (TypeScript): CRM, editor and site renderer in one codebase
- Supabase: Postgres, auth, storage
- Vercel: hosting and preview deploys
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
- **Check before offering.** Before recommending any tool, service, plan or setting, confirm from the vendor's current official documentation that it is free for this project's situation (for example, the repo is public, one maintainer, expected usage). Name the limits that matter and link the source. If it can't be confirmed, say so instead of guessing.
- If the only good option costs money, say so plainly and give the best free alternative, including what it gives up.
- Prefer free options that don't lock us in, so nothing forces a paid upgrade later.
- Ask before creating any external account or project, even a free one.

## Folder conventions

Code lives in `src/`. Each folder has a short `README.md` saying what belongs there and what must not. Read it before adding code to a folder.

| Folder         | Holds                                                        | Must not import from                              |
| -------------- | ------------------------------------------------------------ | ------------------------------------------------- |
| `src/spec`     | Zod schemas, inferred types, migrations, diffing             | any other `src/` folder                           |
| `src/sections` | Section components and variants (tokens only)                | `renderer`, `editor`, `crm`, `ai`, `export`       |
| `src/renderer` | Spec → pages → sections; renders statically                  | `editor`, `crm`, `ai`, `export`                   |
| `src/editor`   | Editing UI, history, live preview                            | (no limit yet)                                    |
| `src/crm`      | Organisations, projects, roles, review, Supabase data access | (no limit yet)                                    |
| `src/ai`       | Claude API calls, prompts, output repair                     | `sections`, `renderer`, `editor`, `crm`, `export` |
| `src/export`   | Static site and data export, form swaps                      | `editor`, `crm`, `ai`                             |

- The boundaries are enforced by ESLint (`importBoundaries` in `eslint.config.mjs`) and tested in `tests/lint/`. Everything an export needs (`spec`, `sections`, `renderer`) never depends on our servers.
- The lint rule matches the `@/` alias and climbing relative paths (`../crm`). It does not resolve other import forms.
- To change a boundary, change `importBoundaries`, the test and this table together, and say why in the commit.
- `src/app` (routes) and `src/types` (generated types) are outside this table and may import from any folder.
- A new top-level folder in `src/` needs a `README.md` and an entry here.

## Coding rules

- TypeScript strict mode. No `any` without a comment explaining why.
- Validate the spec with a Zod schema at every boundary (API input, DB read/write, AI output, import/export).
- Section components are mobile-first, use only design tokens, and meet WCAG 2.2 AA.
- Access control is enforced with Supabase row-level security, not only in the UI.
- Clients can never delete content.
- Never commit secrets. Use `.env` files and keep `.env` in `.gitignore`.
- Small commits with clear messages. Work in the order of the build order in the brief (section 8).

## Task tracking

The task list is `docs/tasks.md`. It follows the brief's build order.

- Before starting work, find the task in `docs/tasks.md` and work on it in order.
- When a task meets the definition of done below, tick its checkbox (`- [ ]` → `- [x]`) in the same branch and pull request as the work. Put the task ID in the commit message (for example `feat(P1.2): section content schemas`).
- Never tick a task whose tests are missing or failing. If a task is only partly done, leave it unticked and add a short note under it saying what's left.
- If work turns up a new task, add it to the right phase in `docs/tasks.md` instead of doing it silently.
- When every task in a phase is ticked, check the phase's "Done when" line before starting the next phase.
- **Next-task prompt:** after a task's squash-merge, once CI on `main` is confirmed green, end the reply with a ready-to-paste prompt (in one code block) for the next unticked task in `docs/tasks.md`. Build it from the files, not from memory, and use the same structure as the previous prompt: files to read first; the task and a suggested branch name; context (what was just merged, with PR number and commit, and decisions later tasks must keep); scope boundaries (which later tasks own what); tests; and the machine rules (one browser session at a time, don't stop other Supabase stacks, `pnpm test:all` before committing, ask before merging, tags pushed by the owner, stop after the task). If the task is the last in its phase, say so and name the "Done when" check and tag. The prompt itself ends with this same instruction, so the chain continues.

## Branching and pull requests

- **One branch per task.** Group several tasks in one branch only when they're small, closely related and tested together. One pull request should be reviewable in about 15 minutes.
- **Never commit code straight to `main`.** Always branch from an up-to-date `main`.
- **Branch names:** task ID plus a short description, in lowercase with hyphens. For example `p1.2-section-schemas`, or `p0.3-p0.4-supabase-rls` for a group.
- **Pull requests:** the title starts with the task ID or IDs (for example `P1.2: Section content schemas`). The body lists the tasks covered, what was tested, and anything left for later. The pull request includes the ticked checkboxes in `docs/tasks.md`.
- **Merging:** merge only when CI is green and the definition of done is met. Squash-merge, so each task is one commit on `main`. Delete the branch after merging.
- **Phase complete:** when a phase's "Done when" check passes, tag `main` (for example `phase-1-done`) and push the tag.
- **Branch protection:** the repo is private (decided 2026-11-25). GitHub branch protection and rulesets on private repos need a paid plan, so they are not used. The rules above (no direct commits to `main`, merge only when CI is green) are followed by discipline instead. Never push to `main` directly, and check the CI result before every squash-merge. A free local guard backs this up: `.githooks/pre-push` rejects any push to `main`. Enable it once per clone with `git config core.hooksPath .githooks`. It replaces the global hooks folder for this repo, so `.githooks/post-merge` calls the global `post-merge` hook. Do not use `--no-verify` to get past it.
- **Vercel:** the Hobby plan is for non-commercial use. The owner accepts this for now and will upgrade if the project is commercialised. Don't raise it again.

## Local-only period (until 2 December 2026)

The free Actions minutes ran out (1,805 of 2,000 used by 28 Nov; they reset on 1 Dec). Until **2 December 2026** nothing goes to GitHub. This section overrides the branching, merging and next-task rules below for that period, and only for it. Delete it when the period ends (task P0.8).

**Do not:** push anything (branches or tags), open or merge a pull request, run or wait for CI, or run any workflow. Tags and pushes are the owner's anyway.

**Do, for every task, in order, without stopping between tasks:**

1. **Stacked branches.** Nothing merges to `main` in this period, so task N+1 needs task N's code. Branch each task from the previous task's branch (the first from the tip of the stack, or `main` if the stack is empty). Name: task ID plus a short description, as usual. Keep `main` untouched. Record the order in `docs/local-work-log.md` (branch, task, base branch, last commit).
2. **Same quality gate, local only.** Tests for every task as in "Testing", scoped runs while working, and the **full `pnpm test:all` before each commit** (CI cannot catch anything now). Small commits, task ID in the message, checkbox ticked in the same branch. A tick means "green locally"; note in the task's "Left" line that CI has not run.
3. **Screenshots.** Update the `-darwin` baselines locally, for the changed specs only. Never generate `-linux` baselines here. Add every spec that needs them to the "Linux baselines owed" list in `docs/local-work-log.md`; they are made after the push (below).
4. **No questions.** Choose the sensible default, say why in the task's "Decisions" and in the work log, and carry on. Skip a task (and note it in the log) only if it needs the owner: an external account, anything paid, a secret, a hosted-project change or a decision only the owner can make. Then continue with the next task that does not depend on it.
5. **Stop when** the tasks left all need the owner, a phase's "Done when" check needs CI or hosted services, or `pnpm test:all` fails twice for a reason you cannot find. Leave the work log up to date and say what is blocked.
6. **Accuracy comes first, because nobody reviews the stack until the push.** A long stack of unreviewed work can build up mistakes, so every task is a small commit that has been checked, not assumed. Before committing: re-read your own diff line by line as a reviewer would; run `pnpm test:all` and read the failures instead of re-running until green; check each claim you write in the docs (file paths, names, numbers, commands) against the code; confirm every acceptance point in the task text with a test that fails without the change. Never guess an API, a version or a command: read the code or the vendor's current documentation. Never skip, loosen or delete a test to get green. If something cannot be verified locally, say so in the task's "Left" line and in the work log; do not write that it works. Before starting a task, run `pnpm test:all` on the branch you build on; if it is already red, fix that first and say so in the log.
7. **Machine rules still apply:** one browser session at a time, do not stop other Supabase stacks, Docker must be running for integration and e2e.
8. **No next-task prompt** at the end of a task; the work log replaces it.

**After 2 December (the owner pushes; the order matters):**

1. Push `chore/lean-ci` (P0.8) and open it as the first pull request. Its CI run is the first test of the lean workflow.
2. Push the task branches in stack order, each as a **draft** pull request (drafts run nothing). For each, in order: mark ready, run the Linux baseline workflow with `-f spec=<file>` for each spec owed in the log, copy only those files, push, wait for green, squash-merge, then rebase the next branch onto `main` (`git rebase --onto main <old base> <branch>`).
3. Tag a phase only after its pull requests are merged and its "Done when" check passes on `main`.

## Testing (required for every task)

Tests are part of every task, not a separate phase. A task is done only when:

1. **Tests exist for the new behaviour.** Use the right level:
   - Unit tests (Vitest) for logic: schemas, migrations, token and palette maths, contrast checks, diffing, AI output parsing.
   - Integration tests for anything that touches the database or storage: repository functions, version history, and **RLS policies** (every role, plus cross-organisation access).
   - Component tests plus **axe accessibility checks** for every section component and editor UI.
   - **Screenshot tests** (Playwright) at 320, 360, 390, 430, 768, 1024 and 1280px for every section variant and template.
   - End-to-end tests (Playwright) for each user flow when a phase completes it (questionnaire → site, edit → version, review, export, publish).
2. **Bugs get a test.** Every bug fix comes with a test that fails before the fix and passes after it.
3. **The scoped local checks pass** (see "Scoped test runs" below). The full suite runs in CI and must be green before merge.
4. **CI is green** on the commit or PR.
5. **AI calls are not hit in tests.** Use recorded fixtures or mocks for the Claude API and the scraper, so tests are repeatable and free.
6. **Tests are never deleted or skipped to make the suite pass.** If a test is wrong, fix it and explain why in the commit message.

## Scoped test runs (saves time and tokens, never weakens the gate)

CI runs the **full suite on every PR** and is the final gate. Local runs are scoped to the change.

**While working and before each commit, always run:** `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, plus the tests for what changed:

- Unit/component: `pnpm exec vitest run --project unit --project component --changed origin/main`. This covers new and edited files across the whole branch (committed or not) and the tests that import them. Always also run the new test files for the task by path, so new tests are never skipped.
- Integration: only if the diff touches `supabase/`, `src/crm`, `src/spec` persistence or RLS. Then run the affected integration files.
- Screenshots and e2e: only if the diff touches `src/sections`, `src/renderer`, `src/editor`, design tokens, global CSS or `src/app` UI. Run just the affected specs (`pnpm exec playwright test <file>`), not the whole set.
- Never run screenshots or e2e for docs, schema-only, AI-prompt or pure-logic changes.

**Run the full `pnpm test:all` locally when the diff touches shared code:** `src/spec` schemas or types, design tokens, shared layout or global CSS, `package.json`/lockfile, config files (ESLint, Vitest, Playwright, tsconfig, Next), `supabase/migrations`, or CI workflows. Also run it before closing the last task of a phase.

**Merge gate (unchanged):** squash-merge only when CI is fully green. A scoped local run never replaces CI. If CI fails on something the scoped run skipped, fix it, and add that path to the full-suite list above.

**Token hygiene:** run tests with quiet output (for example `--reporter=dot` or `2>&1 | tail -40`), read only failures, and don't re-run a passing suite unless code changed. Never re-run screenshot suites to "double check" unchanged UI. Update baselines only for files the task changed.

**Phase end:** before tagging a phase, run the full suite on `main`, including e2e for the phase's user flows.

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
db:start:       pnpm db:start       (local Supabase in Docker; needs Docker running)
db:stop:        pnpm db:stop
db:status:      pnpm db:status      (prints the local URLs and keys for .env.local)
db:reset:       pnpm db:reset       (re-applies supabase/migrations, then supabase/seed.sql)
db:types:       pnpm db:types       (regenerates src/types/database.types.ts; run after every migration)
```

Local Supabase uses ports 54620 to 54629, so it can run beside other Supabase projects. Studio (dashboard) is on at http://127.0.0.1:54623. Analytics (log viewer) is off in `supabase/config.toml` because it needs a lot of memory and nothing uses it. If `pnpm db:start` times out on Studio while several other Supabase stacks are running, stop the other stacks or set `[studio] enabled = false`.

How the test kinds work, RLS helpers, mocks and fixtures: `docs/testing.md`.

Requires Node `^22.12 || ^24 || >=26` and pnpm 11.
