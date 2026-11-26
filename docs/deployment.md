# Deployment: Vercel and hosted Supabase

How the app is hosted (P0.6). Everything here runs on free plans (see "Cost rule: free only" in `CLAUDE.md`). No secrets are stored in this file.

## Vercel

- **Plan:** Hobby (free), on the owner's personal team. Hobby can only connect to Git repositories owned by a user account, not a GitHub organisation, so the repo must stay under the personal account. Hobby is for non-commercial use; the owner has accepted this for now.
- **Project:** imported from the GitHub repo, production branch `main`, framework preset Next.js, root directory `./`. Build, install and output commands are the defaults, with no overrides.
- **Deployments:** a push to `main` deploys to production. A pull request gets a preview deployment, and Vercel adds its status to the PR. This is separate from GitHub Actions: Vercel builds use no Actions minutes.
- **Preview protection:** Vercel Authentication is on for previews, so only people logged in to the Vercel account can open a preview. Production domains stay public. Check the setting under Settings, Deployment Protection if previews ever open without a login.
- **Environment variables (P1.5b):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` are set in Vercel, entered by the owner. The secret key is not a `NEXT_PUBLIC_` name and is marked Sensitive. The app reads none of them yet. `DATABASE_URL` is deliberately **not** set: nothing reads it, and on Vercel it would probably need the Supabase pooler connection string rather than the direct one (the direct host is IPv6-only on Free; not yet confirmed in the docs). Add it, with that check, when the first task needs a direct connection. Previews use the same variables, so they share the one hosted database.
- **Vercel's Supabase integration is not used.** Through the Marketplace, Vercel bills Supabase usage, which cannot be confirmed as free. Create and manage Supabase projects on supabase.com instead.

Free-plan limits that matter (Hobby): 100 deployments a day, 1 concurrent build, 45-minute builds, 100 GB of fast data transfer a month. Past a limit you wait until the 30 days pass; the docs do not mention automatic charges. Sources:

- <https://vercel.com/docs/plans/hobby>
- <https://vercel.com/docs/limits>
- <https://vercel.com/docs/package-managers> (pnpm 11 is listed as supported)
- <https://vercel.com/docs/deployment-protection>

## Hosted Supabase

- **Plan:** Free, on the owner's organisation, created directly on supabase.com (not through Vercel). Project `crm-webdesigner`, ref `<project-ref>`, region eu-west-1.
- **Linked and migrated (P1.5b, 2026-11-26):** `supabase link --project-ref <project-ref>` was run by the owner (the database password never leaves their terminal), then `supabase db push` applied `20261125233647_rls_baseline`, `20261126133826_core_tables` and `20261126140400_organisation_settings`. The link is stored in `supabase/.temp/` (git-ignored), so every clone must run `supabase link` itself. **Never run `supabase db reset --linked`**, and `pnpm test:integration` only resets the local stack.
- **Seed rows:** `supabase db push` does not run `supabase/seed.sql`. Its two rows (organisation #1 `Agency`, id `00000000-0000-4000-8000-000000000001`, then its `organisation_settings` row) were inserted with `supabase db query --linked -f supabase/seed.sql`. The file is idempotent (`on conflict do nothing`), so it can be re-run. A later migration that needs more seed data on the hosted project must say so in the task.
- **Verified after the push:** the three migrations are recorded; the five tables exist with RLS on and no policies; `service_role` holds exactly the grants the migrations list; `anon` and `authenticated` hold no privilege on any public table (so explicit grants worked with automatic grants off); both seed rows exist.
- **Settings chosen:** Data API on; "Grant API access to new tables automatically" off (access is granted explicitly in migrations); "Enable RLS on new tables automatically" on. GitHub integration not connected.
- **Limits that matter (Free):** 2 active projects across all organisations the owner administers; 500 MB database, 1 GB storage, 50,000 monthly active users, 5 GB egress per month; **projects are paused after 1 week of inactivity** (resume from the dashboard); **no automatic backups**; **no database branching**, so preview deployments cannot get their own database and would share this one.
- **Before real client data:** the lack of backups and the pausing need a decision (X.1 in `docs/tasks.md`). Do not store anything that cannot be lost on this plan.
- **Keep-alive:** planned as task P1.5c in `docs/tasks.md`, once the hosted project holds data. Supabase's docs do not say whether automated pings count as activity.
- **Not confirmed in the docs:** what a Free project does when a quota is exceeded. Watch the usage page.

Sources:

- <https://supabase.com/pricing>
- <https://supabase.com/docs/guides/platform/billing-on-supabase>
- <https://supabase.com/docs/guides/deployment/branching>
- <https://supabase.com/docs/guides/api/securing-your-api>
