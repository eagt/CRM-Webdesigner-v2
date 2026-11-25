# Testing guide

How the test infrastructure (P0.2a) is laid out and how to use it. The rules for _what_ must be tested are in `CLAUDE.md`.

## Kinds of test

| Kind | Command | Where | Needs |
| --- | --- | --- | --- |
| Unit | `pnpm test` | `src/**/*.test.ts`, `tests/**/*.test.ts` | nothing |
| Component + axe | `pnpm test` | `src/**/*.test.tsx`, `tests/**/*.test.tsx` | nothing |
| Integration (incl. RLS) | `pnpm test:integration` | `tests/integration/**/*.test.ts` | local Supabase running (`pnpm db:start`) |
| Screenshots | `pnpm test:screenshots` | `screenshots/*.spec.ts` | Chromium installed |
| End-to-end | `pnpm test:e2e` | `e2e/*.spec.ts` | Chromium installed |
| **Everything** | `pnpm test:all` | | all of the above |

`pnpm test:all` runs typecheck, lint, format check, unit and component tests, integration tests, then Playwright (e2e and all seven screenshot widths) in one run, so the app is built once. It stops at the first failure.

Run only one Playwright invocation at a time on this machine.

## Network guard: no real AI or scraper calls

`tests/setup/no-network.ts` runs in every Vitest project. Any `fetch`, `http` or `https` request to a host other than localhost throws `ExternalNetworkError`. A test that forgets to mock fails loudly instead of spending money or hitting a real site. Localhost stays open for the local Supabase stack.

## Integration tests and the database

- `pnpm test:integration` runs `supabase db reset --local` once before the files run: migrations, then `supabase/seed.sql`. Every run starts from the same state.
- **That wipes this project's local database** (and nothing else). Do not keep dev data you care about in it. The global setup refuses to run unless the stack reports a localhost URL.
- Files run one at a time because they share the one database.
- Connection details come from `supabase status -o env`, so no keys are stored anywhere. Helpers are in `tests/helpers/supabase.ts`: `serviceClient()` (bypasses RLS), `anonClient()`, `withPg()` (direct SQL).
- Tests that create data clean up after themselves. The next run resets anyway.
- When P1.5 seeds the agency as organisation #1, add an integration test that asserts it exists, so a broken seed is caught.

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

When P0.4, P1.5 and P5.2 land:

1. In `tests/helpers/rls.ts`, rewrite `seedMembership` to insert into the real `organisations` and `memberships` tables (the service client bypasses RLS). It is the only place that decides who belongs where.
2. Delete `rls-fixture.sql`, `rls-fixture-drop.sql` and the fixture setup calls.
3. In the tests, swap `rls_fixture_items` for the real tables (`projects`, `sites`, `site_versions`, ...). The persona and assertion patterns stay the same.
4. Add the policy-specific cases from P5.8 (one per row of the permissions table, per role, plus cross-organisation).

## Accessibility (axe)

`tests/helpers/axe.ts` provides `expectNoA11yViolations(container, { page? })`, checking WCAG 2.2 A and AA rules. Every section component and editor UI test must call it.

```tsx
const { container } = render(<Hero {...props} />);
await expectNoA11yViolations(container);
```

- Pass `{ page: true }` only when rendering a whole page, so landmark rules apply. Section components sit inside a page's landmarks, so `region` is off by default.
- `color-contrast` is off in these tests because jsdom has no layout, so axe cannot compute colours. Contrast is covered by the contrast checker (P2.3) and the screenshot pass.

## Screenshots

`screenshots/*.spec.ts` run once per width: 320, 360, 390, 430, 768, 1024 and 1280px (`screenshots/widths.ts`, one Playwright project each). Baselines are saved next to the spec in `*-snapshots/`, named per width and platform.

- Update baselines after an intended visual change: `pnpm test:screenshots:update`, then review the image diff in the pull request.
- Baselines are platform-specific (`-darwin`). CI runs on Linux, so P0.5 must generate and commit `-linux` baselines (for example by running the update command in CI's container) before screenshot tests can gate merges.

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

Calls past the end of the script throw, so an unplanned AI call fails the test. Fixtures are JSON in `tests/fixtures/claude/`. `hero-copy.json` is a placeholder; replace it with real recorded questionnaire-to-spec output when P3.3 lands.

**Scraper** (`tests/mocks/scraper.ts`):

```ts
const scraper = createMockScraper({
  "https://bakery.example/": loadScraperFixture("bakery-home"),
  "https://blocked.example/": new Error("403"),
});
```

Unknown URLs throw. Fixtures are JSON in `tests/fixtures/scraper/`.

**Recording new fixtures:** do it by hand, once, outside the test run: make the real call in a throwaway script, save the response as a fixture JSON, review it for personal or secret data, and commit it. Tests only ever replay.

When the real Claude client (P3.3) and scraper (P7.1) exist, move the `ClaudeClient` and `Scraper` interfaces into their modules and have the mocks import them, so the mocks cannot drift from the real shape.
