# Deployment: Vercel and hosted Supabase

How the app is hosted (P0.6). Everything here runs on free plans (see "Cost rule: free only" in `CLAUDE.md`). No secrets are stored in this file.

## Vercel

- **Plan:** Hobby (free), on the owner's personal team. Hobby can only connect to Git repositories owned by a user account, not a GitHub organisation, so the repo must stay under the personal account. Hobby is for non-commercial use; the owner has accepted this for now.
- **Project:** imported from the GitHub repo, production branch `main`, framework preset Next.js, root directory `./`. Build, install and output commands are the defaults, with no overrides.
- **Deployments:** a push to `main` deploys to production. A pull request gets a preview deployment, and Vercel adds its status to the PR. This is separate from GitHub Actions: Vercel builds use no Actions minutes.
- **Preview protection:** Vercel Authentication is on for previews, so only people logged in to the Vercel account can open a preview. Production domains stay public. Check the setting under Settings, Deployment Protection if previews ever open without a login.
- **Environment variables:** none are set yet because the app reads none. When the app starts using Supabase (see `.env.example`), add the same names in Vercel under Settings, Environment Variables, and keep the secret key out of the `NEXT_PUBLIC_` names.
- **Vercel's Supabase integration is not used.** Through the Marketplace, Vercel bills Supabase usage, which cannot be confirmed as free. Create and manage Supabase projects on supabase.com instead.

Free-plan limits that matter (Hobby): 100 deployments a day, 1 concurrent build, 45-minute builds, 100 GB of fast data transfer a month. Past a limit you wait until the 30 days pass; the docs do not mention automatic charges. Sources:

- <https://vercel.com/docs/plans/hobby>
- <https://vercel.com/docs/limits>
- <https://vercel.com/docs/package-managers> (pnpm 11 is listed as supported)
- <https://vercel.com/docs/deployment-protection>

## Hosted Supabase

- **Plan:** Free, on the owner's organisation, created directly on supabase.com (not through Vercel). A project exists but is not linked to this repo yet, and no migrations have been pushed to it. Linking and pushing happen in a later task and need the owner's approval first.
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
