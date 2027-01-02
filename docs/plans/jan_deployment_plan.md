# Plan: faster deploys without weaker checks

Status: **approved by the owner on 2027-01-02; phases 0 and 1 may start.** Phase 1 is done and live (PR #196, `f417acec`, 2027-01-02). Phase 2 has not started. Written 2027-01-02.

Tick a task (`- [x]`) only when its tests exist and pass. If a task is partly done, leave it unticked and write what is left under it.

## 1. Goal

Shipping a change takes 30 to 50 minutes. Cut that by removing wasted work, not by removing checks.

| Case | Today | Target |
| --- | --- | --- |
| Only docs or tests changed | a full check and a deploy, 20+ min | no deploy, seconds |
| Shared code changed | the full check twice, 40 to 46 min | the full check once |
| One full check | 20 to 23 min | about 13 to 16 min (estimate, to be measured in phase 2) |

**Rule for the whole plan:** every version that goes live has passed the full check. Scoped checks before a deploy are not part of phases 1 and 2.

## 2. What we found (2027-01-02)

- **Deploys that changed nothing.** #191, #192, #193 and #194 changed only docs, tests and screenshot pictures. Each was still fully checked and deployed.
- **The same code checked twice.** For shared code, `pnpm run deploy -- --check` runs before the merge and `pnpm run deploy` runs it all again after. When the branch is up to date with `main`, the squash-merged files are identical.
- **Screenshots slowed down in #186.** They took 199 s on 2026-12-31 and 518 to 706 s from 2027-01-01. The number of pictures grew only from 1,228 to 1,291. #186 added `workers: 1` to `playwright.config.ts` for deploy checks, so the pictures are now taken one at a time. This is the likely cause; phase 2 proves it.
- **Why the limit was added:** the comment says the check "shares this machine and its test organisation". That applies to the end-to-end tests. Whether the screenshots need it is task 2.1.

## 3. Phase 0: Set up

- [x] **0.1** Owner approves this plan (2027-01-02).
- [x] **0.2** Add the work to `docs/tasks.md` under "Cross-cutting" as **X.37** (phase 1) and **X.38** (phase 2), each pointing here.
- [x] **0.3** Record a baseline: the seconds per step of one full check on `main`, in section 8.

## 4. Phase 1: Stop wasted work (X.37)

Branch: `x.37-deploy-skip-and-reuse`. Files: `tools/deploy/lib.mjs` (decisions), `tools/deploy/deploy.mjs` (steps), `tests/tools/deploy.test.ts`. Write each test first and see it fail for the right reason.

### 1A. No deploy when the live app is unchanged

- [x] **1.1** Tests, then code, for a function that gets the changed files and answers "deploy" or "nothing to deploy".
  - Only these count as "not in the app": `docs/`, `tests/`, `e2e/`, `screenshots/`, and `.md` files in the root.
  - Anything else, including a file it does not know, means deploy.
  - Tests: docs only; tests only; pictures only; one `src/` file among many docs; `package.json`; `supabase/`; `public/`; an unknown new folder; a file moved out of `src/` (the old path counts too); an empty list.
- [x] **1.2** Compare with the **last version that went live** (last line of `.vercel/deployments.log`), not with the last commit.
  - Tests: an app change merged earlier but never deployed still deploys. A missing log, a broken line or an unknown commit means deploy.
- [x] **1.3** When there is nothing to deploy, stop before the checks, say why in one line, and exit without an error.
- [x] **1.4** Add `--redeploy`, which deploys even when no file changed. It is needed after changing an environment variable on Vercel.
  - Tests: the option is accepted; typos and unknown options are still refused.

### 1B. Never check identical code twice

- [x] **1.5** After a full check passes, save a local record: git's fingerprint of all the files (the tree hash), the Node version and the time. Keep it in `.vercel/`, which is not committed.
  - Save it only if every step passed and the working folder had no uncommitted changes, because the check script itself runs from that folder.
  - Tests: a failed or interrupted check saves nothing; a folder with changes saves nothing.
- [x] **1.6** `pnpm run deploy` skips the checks only if a record matches: same fingerprint, same Node version, less than 24 hours old. Otherwise it runs the full check.
  - Tests: match; one file different; another Node version; 25 hours old; a time in the future; missing or damaged file.
- [x] **1.7** Add `--full`, which ignores the record and runs everything.
- [x] **1.8** Keep every other safety step when the checks are skipped: clean `main`, equal to `origin/main`, upload from a fresh export, entry in the deployments log.

### 1C. Rules, documents and release

- [x] **1.9** Update `CLAUDE.md` ("Repository, GitHub and deploying", "Scoped test runs", "Commands"), `docs/deployment.md` and `docs/testing.md`. Add two rules: bring the branch up to date with `main` before `--check`, and do not run the deploy after a docs-only or tests-only merge.
- [x] **1.10** Scoped checks pass, then `pnpm run deploy -- --check` passes on the branch.
- [x] **1.11** Owner approves. Then pull request and squash-merge.
- [x] **1.12** Try it for real and write the results in section 8:
  - `pnpm run deploy` after this merge. `tools/` is not on the "not in the app" list, so it deploys, and it must reuse the check from 1.10.
  - `pnpm run deploy` again straight after. It must say there is nothing to deploy.
  - The live address answers with HTTP 200.

**Phase 1 is done when:** a docs-only change triggers no deploy, a checked branch is not checked again after its merge, and any doubtful case still runs the full check.

## 5. Phase 2: Faster screenshots (X.38)

Branch: `x.38-screenshot-workers`. Files: `playwright.config.ts`, `tools/deploy/deploy.mjs`, their tests.

- [x] **2.1** Find out why #186 added the limit (its pull request, the work log, past runs), and confirm whether any screenshot test reads or writes the shared test organisation.
- [x] **2.2** Measure the screenshots with 1, 2, 3 and 4 workers on the same commit, with no other heavy work on the Mac. Note the time and any failure or retry.
- [x] **2.3** Test first, then code: the screenshot step gets its own number of workers, and the end-to-end step stays at 1.
- [x] **2.4** Prove it is stable: three full screenshot runs in a row with no failure and no retry. If one fails, use fewer workers. Do not change a picture or loosen a test to get a pass.
- [x] **2.5** `pnpm run deploy -- --check` passes. Update `docs/testing.md`.
- [x] **2.6** Owner approves. Then pull request, merge and deploy. Write the new times in section 8.

**Phase 2 is done when:** the screenshots are clearly faster than the baseline and three runs in a row were clean. If more workers are not stable, keep 1, write down why, and close the phase.

## 6. Phase 3: Measure, then decide

- [ ] **3.1** After five real deploys, write their times in section 8.
- [ ] **3.2** Owner decides: stop here, or plan scoped checks (only the tests for the area that changed).

Scoped checks wait because they are the only idea here that could let a bug go live unnoticed: there is no CI and no second reviewer. If they are wanted later, they get their own plan.

## 7. Risks

| Risk | What protects us |
| --- | --- |
| A real app change is taken for "nothing to deploy" | Short fixed list; everything else deploys; compared with the last live version |
| An old or wrong check is reused | Exact match of all files, same Node version, 24-hour limit, `--full` |
| The live version was changed outside the command, for example a rollback in Vercel, so the log is wrong | Use `--redeploy`; written in `docs/deployment.md` |
| A broken test is merged in a tests-only change | The changed tests run before the merge; the next app deploy runs everything |
| More workers make the screenshots unreliable | Three clean runs required, otherwise stay at 1 |

**To undo:** revert the pull request. The command then checks everything every time, as today. No database change, no new service, no cost.

## 8. Results

| Date | Commit | What ran | Screenshots | Total | Note |
| --- | --- | --- | --- | --- | --- |
| 2026-12-31 | before #186 | full check | 199 s | 13 min | from past logs |
| 2027-01-01 | `744e5b72` | full check | 543 s | 22 min | from past logs |
| 2027-01-02 | `d6efbeeb` (branch, same files as `f417acec`) | full check (`--check`), baseline per step | 556 s | 22 min | install 4 s, typecheck 16, lint 17, format 12, unit and component 110, build 21, database 31, integration 130, e2e 382, screenshots 556 |
| 2027-01-02 | `f417acec` | `pnpm run deploy` after the merge | reused | 47 s | the saved check matched (same tree hash, same Node); only the upload ran (36 s). HTTP 200 on `/sign-in`. |
| 2027-01-02 | `f417acec` | `pnpm run deploy` straight after | skipped | 2 s | "Nothing to deploy. No file differs from the version that is live." |
| 2027-01-02 | `ef48f0c1` (branch) | full check (`--check`), 3 screenshot workers | 219 s | 15 min | install 3 s, typecheck 12, lint 14, format 12, unit and component 98, build 22, database 32, integration 128, e2e 367, screenshots 219. Workers measured on 1,022 shots: 1 = 514 s, 2 = 284, 3 = 217, 4 = 198; three runs at 3 workers: 215, 220, 219 s, no retry. |
| 2027-01-02 | `ed0e3fe3` | `pnpm run deploy` after the merge (#198) | reused | about 1 min | only the upload ran (36 s). `/sign-in` answers 200. |

Phase 1 result: the full check ran once (22 min) instead of twice, and a docs-only change now deploys nothing. Note for later: any commit after a `--check` (even a tick in the plan) changes the tree hash, so ticks and results go in a follow-up docs-only pull request, as done here.

Phase 2 result: the screenshots run with 3 workers (they use no database or organisation); the end-to-end tests stay at 1. Screenshots went from 556 s to 219 s and the full check from 22 to 15 min.
