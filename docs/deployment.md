# Deployment: Vercel and hosted Supabase

How the app is hosted (P0.6). Everything here runs on free plans (see "Cost rule: free only" in `CLAUDE.md`). No secrets are stored in this file.

## Vercel

- **Plan:** Hobby (free), on the owner's personal team. Hobby can only connect to Git repositories owned by a user account, not a GitHub organisation, so the repo must stay under the personal account. Hobby is for non-commercial use; the owner has accepted this for now.
- **Project:** imported from the GitHub repo, production branch `main`, framework preset Next.js, root directory `./`. Build, install and output commands are the defaults, with no overrides.
- **Deployments:** only with `pnpm run deploy` (see "Deploying to production" below). `vercel.json` turns Git deployments off, so a push, a merge or a pull request deploys nothing, and there are no automatic previews.
- **Environment variables (P1.5b):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` are set in Vercel, entered by the owner. The secret key is not a `NEXT_PUBLIC_` name and is marked Sensitive. `DATABASE_URL` is deliberately **not** set: nothing reads it, and on Vercel it would probably need the Supabase pooler connection string rather than the direct one (the direct host is IPv6-only on Free; not yet confirmed in the docs). Add it, with that check, when the first task needs a direct connection.
- **The Preview scope holds no production secret (X.3e).** The three Supabase variables, `SMTP_USER`, `SMTP_PASS` and `OUTBOX_DRAIN_SECRET` are not set for Preview, because there is one hosted database and a preview made by hand would use it. Never add them there. A preview therefore has no database, no sign-in and no email. `APP_URL`, `SMTP_HOST`, `SMTP_PORT`, `TURNSTILE_SITE_KEY` and `EMAIL_PROVIDER` are still set for Preview; none of them gives access on its own. Check with `vercel env ls` (names and scopes). A deployment keeps the variables it was built with, so any preview made before X.3e had the old ones; the 243 that existed were deleted on 2026-12-18 (owner approved).
- **Removing a variable from one scope:** `vercel env rm <NAME> --environment preview` for a variable with its own Preview entry. If one entry is shared with Production, edit the entry's environments instead (dashboard, or `PATCH /v9/projects/<project>/env/<id>` with a new `target`), then compare `vercel env ls` before and after.
- **Vercel's Supabase integration is not used.** Through the Marketplace, Vercel bills Supabase usage, which cannot be confirmed as free. Create and manage Supabase projects on supabase.com instead.

Free-plan limits that matter (Hobby): 100 deployments a day, 1 concurrent build, 45-minute builds, 100 GB of fast data transfer a month. Past a limit you wait until the 30 days pass; the docs do not mention automatic charges. Sources:

- <https://vercel.com/docs/plans/hobby>
- <https://vercel.com/docs/limits>
- <https://vercel.com/docs/package-managers> (pnpm 11 is listed as supported)
- <https://vercel.com/docs/deployment-protection>

## Deploying to production

1. If the change has a migration, apply it first: `supabase migration list --linked`, then `supabase db push`. The command never touches the production database.
2. On `main`, clean and pulled: `pnpm run deploy`.

Before the checks, the command compares `main` with the **last version that went live** (the last line of `.vercel/deployments.log`, not the last commit). If the only differences are under `docs/`, `tests/`, `e2e/`, `screenshots/` or are `.md` files in the root, it says "Nothing to deploy" and stops. Anything else, an unknown file, a missing or broken log line or an unknown commit, means it goes on. Do not run the command after a docs-only or tests-only merge; if you do, it does nothing.

`pnpm run deploy -- --redeploy` deploys even when no file differs. Use it after changing an environment variable on Vercel, or after the live version was changed outside the command (a rollback in the dashboard), because the log cannot know about that.

A passed full check is saved in `.vercel/check-record.json` (local, not committed): the files' fingerprint (git's tree hash), the Node version and the time. The next `pnpm run deploy` skips the checks only if the fingerprint and Node version match and the record is under 24 hours old. It is saved only when every step passed and the working folder had no uncommitted or untracked files, because the check script runs from that folder. Any doubt runs the full check. `--full` ignores the record; `--check` always runs the full check. **Bring the branch up to date with `main` before `pnpm run deploy -- --check`**, so that after the squash-merge the files are identical and the deploy reuses the check.

It refuses unless the branch is `main`, there are no uncommitted or untracked files, `HEAD` equals `origin/main`, Node matches `.nvmrc`, the folder is linked to Vercel (`.vercel/project.json`, from `vercel link`) and Docker is running. It then runs every check (unless a saved pass for the same files is reused, see below) on a fresh export of that commit (`docs/testing.md`, "The full run"), repeats the Git checks, and uploads a second fresh export of the same commit with `vercel deploy --prod --meta gitCommitSha=<sha>`. Vercel builds it with the Production variables. Each deploy is logged in `.vercel/deployments.log` (local, not committed).

If a check fails, nothing is deployed. If the upload or the Vercel build fails, **it may or may not be live**: look at the Vercel dashboard.

`pnpm run deploy -- --check` runs the checks on the current commit and deploys nothing. Options: `--check`, `--full`, `--redeploy` (not together with `--check`); anything else is refused.

A changed environment variable also goes live with the next `pnpm run deploy`.

### Security headers (X.3d)

Set in `src/app/security-headers.ts` and fixed at build time. After a change to them, check production with `curl -sI https://<app address>/sign-in`. `Strict-Transport-Security` is sent only by a Production build.

### Decision and accepted risks (owner, 2026-12-17)

CI, preview deployments and branch protection were replaced by this command so the repo can be private and stay free. Accepted:

- Anyone with write access can push to `main` unchecked. Today that is only the owner.
- The checks run on the owner's laptop, on macOS only. Nothing independent re-runs them.
- A manual `vercel deploy --prod`, or a Redeploy in the dashboard, bypasses the checks.
- GitHub secret scanning and push protection are not available on a private Free repo.

Revisit all of this if someone else gets write access.

## Hosted Supabase

- **Media files stored under an older name** (`org/<organisation>/<unique>/...`, before X.3c): since X.30 no company may list them; only an administrator of the organisation reaches one through the API, and the public address still works. The record that used to say which company owned one (`private.claim_legacy_media()`) was removed.

- **Plan:** Free, on the owner's organisation, created directly on supabase.com (not through Vercel). Project `crm-webdesigner`, ref `<project-ref>`, region eu-west-1.
- **Linked and migrated (P1.5b, 2026-11-26):** `supabase link --project-ref <project-ref>` was run by the owner (the database password never leaves their terminal), then `supabase db push` applied `20261125233647_rls_baseline`, `20261126133826_core_tables` and `20261126140400_organisation_settings`. (P1.5c later pushed `20261126145312_keepalive` and P1.6 pushed `20261126154500_create_site_function` the same way, each after a `--dry-run` that listed only that migration.) The link is stored in `supabase/.temp/` (git-ignored), so every clone must run `supabase link` itself. **Never run `supabase db reset --linked`**, and `pnpm test:integration` only resets the local stack.
- **Seed rows:** `supabase db push` does not run `supabase/seed.sql`. Its two rows (organisation #1 `Agency`, id `00000000-0000-4000-8000-000000000001`, then its `organisation_settings` row) were inserted with `supabase db query --linked -f supabase/seed.sql`. The file is idempotent (`on conflict do nothing`), so it can be re-run. A later migration that needs more seed data on the hosted project must say so in the task.
- **First project (2026-11-30):** the hosted database had one organisation, one membership (the owner, admin) and no project, so the live questionnaire could not write a site (nothing in the app creates a project yet; see X.7). With the owner's approval, one row was inserted by `supabase db query --linked`: `insert into public.projects (organisation_id, name)` for the single organisation, name `First project`, live (`archived_at` null). No migration and no change to `supabase/seed.sql`. A read-only query afterwards showed 1 project, in that organisation, live.
- **Verified after the push:** the three migrations are recorded; the five tables exist with RLS on and no policies; `service_role` holds exactly the grants the migrations list; `anon` and `authenticated` hold no privilege on any public table (so explicit grants worked with automatic grants off); both seed rows exist.
- **Settings chosen:** Data API on; "Grant API access to new tables automatically" off (access is granted explicitly in migrations); "Enable RLS on new tables automatically" on. GitHub integration not connected.
- **Limits that matter (Free):** 2 active projects across all organisations the owner administers; 500 MB database, 1 GB storage, 50,000 monthly active users, 5 GB egress per month; **projects are paused after 1 week of inactivity** (resume from the dashboard); **no automatic backups**; **no database branching**, so preview deployments cannot get their own database, and they are given no Supabase variables (see "Vercel" above).
- **Before real client data:** backups are made by `pnpm run backup` (see "Backups of the hosted database"); the pausing is handled by the keep-alive. Do not store anything that cannot be lost on this plan.
- **Keep-alive (P1.5c):** migration `20261126145312_keepalive` adds `public.keepalive()` (returns `now()`, reads and writes nothing). Execute is revoked from PUBLIC, `anon`, `authenticated` and `service_role` and granted to `anon` only, which is the role the publishable key maps to when no user is signed in. So the publishable key can call it, and the secret key, a signed-in user and a request with no key cannot. The workflow `.github/workflows/supabase-keepalive.yml` calls it with `POST /rest/v1/rpc/keepalive` (key on the `apikey` header) at 05:17 UTC every 3 days (`17 5 */3 * *`: days 1, 4, 7 ... of each month, so the gap is at most 3 days, and 1 day at a month boundary), and on demand (`gh workflow run supabase-keepalive.yml`). It needs two repo secrets, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (Settings, Secrets and variables, Actions, entered by the owner). It prints only the HTTP status and the returned timestamp, and fails on anything but a 200. Whether GitHub emails you about a failed scheduled run depends on your notification settings (Settings, Notifications, Actions); check them, because a red run is the first sign something is wrong.
  - **Does a ping count as activity? Not documented.** Supabase says only that it "may pause" Free projects "that exhibit low activity in a 7-day period" ([going into production](https://supabase.com/docs/guides/deployment/going-into-prod)). What counts as activity, and the warning email (the project brief assumes one about a week before pausing), are not in the docs. So this is a best effort: the call reaches Postgres and runs a query, which is the strongest signal a script can send. Do not assume it works: if Supabase's pause warning email ever arrives, the ping is not enough. Resume the project from the dashboard and replace the function with something that also touches a table, or accept manual resumes. Watch for the warning email in the weeks after setup.
  - **Actions minutes:** about 10 runs a month, each a few seconds. If every job is billed as one whole minute (the billing page does not say whether jobs are rounded up), that is about 10 minutes a month, 0.5% of the roughly 2,000 Linux minutes that the $12 included for a private repo on the Free plan buys at $0.006 a minute ([GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)). Scheduled runs only start from the default branch, can be delayed at busy times (so the minute is off the hour), and use UTC ([events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)). The docs say scheduled workflows are disabled after 60 days without repository activity in a *public* repo; they say nothing about private repos, so check the Actions tab if the project goes quiet.
  - **Why `anon` and not `authenticated`:** the ping must work with no user session. `anon` can run only this function; it has no table privilege (checked after the push: `anon` and `authenticated` hold nothing on the five tables).
- **Site creation function (P1.6):** `public.create_site(...)` inserts a site and its version 1 in one transaction. Checked on the hosted project after the push with `has_function_privilege`: `service_role` can execute it, `anon` and `authenticated` cannot. No seed change, and no data was written to the hosted project.
- **Not confirmed in the docs:** what a Free project does when a quota is exceeded. Watch the usage page.

Sources:

- <https://supabase.com/pricing>
- <https://supabase.com/docs/guides/platform/billing-on-supabase>
- <https://supabase.com/docs/guides/deployment/branching>
- <https://supabase.com/docs/guides/api/securing-your-api>
- <https://supabase.com/docs/guides/api/api-keys> (the publishable key maps to `anon`, or `authenticated` with a signed-in user; the secret key to `service_role`)
- <https://supabase.com/docs/guides/deployment/going-into-prod> (pausing of Free projects)
- <https://supabase.com/docs/guides/database/functions> (functions run by any role unless execute is revoked)

## Backups of the hosted database (X.22)

Supabase Free has no automatic backups, so `pnpm run backup` makes them. It is free: it uses the Supabase CLI (already logged in and linked, so no password or key is stored) and Docker.

- **What it saves** to `BACKUP_DIR`: the table definitions (`platform.sql.gz` for Supabase's own `auth` and `storage`, `schema.sql.gz` for ours), all data including the sign-in accounts (`data.sql.gz`), the files in Storage (`storage/`), and `manifest.json` (file sizes, checksums and a row count per table). It keeps the newest 14 (`BACKUP_KEEP`).
- **Where:** `BACKUP_DIR` in `.env.local` (or the environment). It must be outside this repository: the command refuses a folder inside it. It holds client data, so never commit it. For a copy that survives this laptop, point `BACKUP_DIR` at a folder in iCloud Drive or on an external disk.
- **When:** every day at 03:30 by a macOS launchd job (`tools/backup/com.crm-webdesigner.backup.plist`, installed in `~/Library/LaunchAgents/`; log in `~/Library/Logs/crm-webdesigner-backup.log`). The Mac must be on; a run missed while it was asleep happens when it wakes. Install on a new machine: replace `REPO_PATH` and `HOME_PATH` in the plist, copy it to `~/Library/LaunchAgents/`, then `launchctl bootstrap gui/$(id -u) <file>`.
- **List:** `pnpm run backup -- --list`.
- **Test a restore:** `pnpm run backup -- --restore-test [name]` checks the checksums, restores the latest (or the named) backup into a throwaway Docker database and compares the row count of every table and of the sign-in accounts. It stops with an error if anything differs. Run it after any change to this tool and about once a month.
- **To restore for real:** start a Supabase database, run the three files in this order with `psql`: `platform.sql`, `schema.sql`, `platform.sql` again (the storage policies need functions that `schema.sql` creates), then `data.sql`. The restore test does exactly this in `tools/backup/backup.mjs`.
- **Not covered:** Vault secrets and the `pg_cron` job settings are not in the dump (re-create them as in "Transactional email" above). The backup is only as safe as the folder it is in.

## Custom domains (P11.3)

**How it works.** A team member adds a domain in the editor's Domains panel. The domain is `pending` until the server finds our own record: `TXT _webdesigner.<host>` = `webdesigner-verify=<token>`. Vercel marks a domain verified as soon as it is added, so its answer proves nothing about who typed the name. Only after our proof is the host added to the Vercel project (domains API, REST, token). The site then answers on that host once DNS points at Vercel and the certificate is issued (automatic, free). A request whose `Host` is not ours is rewritten to `src/pages/api/live-host/[[...slug]].ts`, which looks the host up with `published_site_by_host(host)`; any unknown host is a plain 404. Nothing is added to Vercel before proof.

**Limits.** Hobby allows 50 custom domains per project (<https://vercel.com/docs/limits>, read 2026-12-28). Our cap is 10 per site. The bare name and `www` count as two. A Hobby token can call the domains API: confirmed on 2026-12-29 with a real subdomain.

**To turn it on (owner):**

1. Create a Vercel access token at <https://vercel.com/account/tokens> (free).
2. Set `VERCEL_DOMAINS_TOKEN` and `VERCEL_PROJECT_ID` (and `VERCEL_TEAM_ID` if the project is in a team) on Vercel production: `vercel env add <NAME> production`.
3. Run `pnpm run deploy`. The migration `20261231120000_site_domains.sql` must be on the hosted project first.
4. Try one real domain: add it, create the TXT record, press Check Now, then create the A or CNAME record Vercel shows, and open it over HTTPS.
5. Check both the `www` name and the bare name.

Do not add a domain to the Vercel project by hand. Published sites also need `PUBLIC_SITES_ENABLED=true`.

## Error monitoring (X.2)

Server errors go through `src/monitoring` (see its `README.md`). With no `SENTRY_DSN` they are one JSON line in the Vercel log (search for `"monitoring":true`). With a DSN they also go to Sentry.

- **Chosen: Sentry, Developer plan.** Free, one user, 5,000 errors a month, 30 days kept, email alerts, unlimited projects. Source: <https://sentry.io/pricing/> (checked 2026-12-28). The plan has no card on file, so there is no charge path; if the 5,000 run out, events are dropped, not billed (confirm in the sign-up screen). One user means only the owner gets alerts. The reporter sends one problem once a minute and at most 60 an hour per server instance, so a loop cannot use the month's quota in minutes.
- **What is sent:** error class, a scrubbed message and stack, a fixed label for where, the route with ids as `:id`, Next.js's digest, the Vercel environment and the first 12 characters of the commit. **Never sent:** headers, cookies, request bodies, user, IP, spec content, client text, secrets. Written by hand against the envelope API (no SDK, no browser code): <https://develop.sentry.dev/sdk/foundations/transport/envelopes/>. Residual: a message is cleaned by pattern, so a short piece of text inside an error message could still pass.
- **Not covered:** errors in the visitor's browser; Supabase, Vercel or Resend outages (their own status pages); the `pg_cron` outbox job.
- **To turn it on (owner):** create a Sentry account and one project (platform "Node.js"), copy the DSN, run `vercel env add SENTRY_DSN production`, deploy, then click "Send Test Error" on the People and Access page (full steps in `docs/going_live.md`). In the project's Alerts, keep "new issue" email on.

## Transactional email (P6.5b)

Email is off until `EMAIL_PROVIDER` is set. Set these in Vercel for Production only (never put `SMTP_USER` or `SMTP_PASS` in the Preview scope: see "Vercel" above), then redeploy; a variable change only applies to a new deployment:

| Variable | Value |
| --- | --- |
| `EMAIL_PROVIDER` | `smtp` (empty keeps email off; `local` is for Mailpit in development only) |
| `SMTP_HOST`, `SMTP_PORT` | your provider's SMTP host, and `587` (STARTTLS) or `465` |
| `SMTP_USER`, `SMTP_PASS` | the SMTP login. Set both or neither. Mark `SMTP_PASS` Sensitive. |
| `APP_URL` | the public address of the app, for example `https://your-app.vercel.app`. Used for the links in emails (without it an email says "sign in" instead) and, for a published site, the canonical address, social image and sitemap (without it those are left out). |

- **There is no `EMAIL_FROM`.** The sender comes from `organisation_settings`: `email_sender_name` (else `agency_name`) and `email_sender_address`. With no sender address nothing is sent. The address must be on a domain the provider has verified.
- **Live check:** sign in as an administrator, open People and access (`/admin`), press "Send test email". It sends to your own address and then sends any queued emails that were waiting (retries). The page says in one sentence what happened and how many queued emails were sent, are waiting for a retry, or failed. No secret or raw provider error is shown.
- Failed notification emails are retried on a timer (below), when the next notification is sent, or when the test button is pressed.

### Outbox timer (P6.5c, moved to Supabase Cron in X.26)

A `pg_cron` job in the hosted database (`email-outbox-drain`, migration `20261217163000_email_outbox_cron`) calls `POST /api/email/drain` every 15 minutes (at minutes 7, 22, 37 and 52) through `pg_net`. The route sends the queued emails that are due and returns only counts, for example `{"sent":0,"retry":0,"failed":0}`, or `{"status":"off"}` when `EMAIL_PROVIDER` is empty.

It needs three values. Never paste the secret in chat or a committed file.

1. Vercel, Production: `OUTBOX_DRAIN_SECRET`, a long random value (`openssl rand -base64 32`), marked Sensitive. A new value applies only after a redeploy.
2. Supabase Vault: `outbox_drain_secret`, the same value.
3. Supabase Vault: `outbox_drain_url`, the app's address (`https://...`, no path).

Without both Vault secrets the job does nothing, which is how a local database behaves.

To check it, run these on the hosted project (`supabase db query --linked "..."`):

- Did the job run: `select start_time, status from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'email-outbox-drain') order by start_time desc limit 5;`
- What the app answered (kept for 6 hours): `select created, status_code, content, error_msg from net._http_response order by created desc limit 5;` A good call is `200` with the counts. `401` means the two copies of the secret differ.
- Call it now: `select private.drain_email_outbox();`

Limits: nobody is told when it fails (X.2 covers alerts). While a request waits in the `pg_net` queue, a role that can log in to the database can read the secret; the secret can only trigger a drain. Sources: <https://supabase.com/docs/guides/cron>, <https://supabase.com/docs/guides/database/extensions/pg_net>, <https://supabase.com/docs/guides/functions/schedule-functions>.
- Provider used for the live test: Mailtrap Live Sending, free plan, domain verified, transactional stream. Check its limits on the Mailtrap pricing page before relying on it.
