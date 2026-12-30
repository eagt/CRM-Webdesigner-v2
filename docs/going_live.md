# Going live

What must be ready before real client data goes in, before the first paying client, and for each site that goes live. Based on the X.1 decision (2026-12-17, see section 9 of `project-brief.md`). Technical detail on the current setup is in `deployment.md`.

## How it works

1. **Testing.** We build the site and show the client a preview on our Vercel, at our address. We pay nothing.
2. **Going live.** The client picks a plan and pays us. We run on paid Vercel and Supabase. We connect the client's domain to their site. They keep the domain where they bought it and only change its DNS records.
3. **Growing.** All clients share one Vercel account and one Supabase project. We don't buy one per client.

If a client wants their own domain, they do not need their own hosting. If a client wants the site on their own hosting, we export it and they upload it. It then runs without us, but our edits don't reach it (each change needs a new export) and their forms need their own form service.

## Before any real client data goes in

- [x] **Backups running and a restore tested** (X.22, 2026-12-28: daily job installed, restore test passed; see `docs/deployment.md`). Supabase Free has no automatic backups, so lost data could not be recovered. Keep the backups outside Supabase and never in this repo.
- [ ] **A plan for Supabase pausing.** A Free project can be paused after about a week of low activity. A keep-alive runs every 3 days, but it is not guaranteed to prevent this. Check that it is green.
- [ ] **Separate test data from client data.** Vercel previews currently use the same hosted database as production.

## Before any site or domain is opened to the public

- [x] Publishing works, with its pre-publish checks (P11.7, P11.1). Checked 2026-12-30: unit, integration and e2e tests pass. The gate checks contrast, placeholders, alt text, captions, the privacy notice and review; it has no screenshot check (owner decision, see P11.1 in `docs/tasks.md`).
- [x] Hosting for published sites works (P11.2). Checked 2026-12-30: unit, integration and e2e tests pass.
- [x] SEO output and redirects work (P11.4). Checked 2026-12-30: unit, integration and e2e tests pass.
- [x] Security review done (X.3). Checked 2026-12-30: the full integration suite (54 files, 1099 tests), the SSRF, prompt-injection and import-boundary unit tests and the security-headers e2e pass. Accepted residuals are listed under X.3 in `docs/tasks.md`; residual (a) is to be raised with the owner when a site goes live.
- [x] Error monitoring running (X.2): verified in production on 2026-12-29 (test error NODE-1 arrived in Sentry). The steps below stay as the record.
- [ ] Custom domains work, including SSL (P11.3): the code is merged and tested with fakes; still needs the owner to create a Vercel token, set `VERCEL_DOMAINS_TOKEN` and `VERCEL_PROJECT_ID` on Vercel and try one real domain (steps in `docs/deployment.md`, "Custom domains"). Hobby allows 50 domains per project.

### Monthly check of Vercel limits (X.35)

Hobby is free but has hard included amounts. Past them Vercel **pauses the team for about 30 days** (it does not charge), and a paused team does not resume by itself. That takes the CRM and every public site down. Sources and the full answer are under X.35 in `docs/tasks.md`.

Once, before `PUBLIC_SITES_ENABLED` is turned on: in Vercel, Account Settings, Notifications, check that usage emails are on and reach an address you read.

Once a month after going live:

1. Open the Vercel project, tab Firewall, rule `live-rate-limit`. Note the allowed requests for the month (included: 1,000,000).
2. Open the team's Usage page. Note Fast Data Transfer (included: 100 GB), CDN Requests (included: 1,000,000) and Function Invocations (included: 1,000,000).
3. If any figure nears its included amount, tell Claude. The free options are to unpublish the busiest site or to wait for the next month. Moving to Pro costs money: ask first.
4. Do nothing else. Vercel's pages do not say what happens past 1,000,000 allowed requests on the rule, so treat it like the others.

### Turn on error monitoring (X.2), step by step

1. Open <https://sentry.io/signup/> and create a free account (Developer plan; no card). Ask Claude first: creating an account needs your OK.
2. Create one project. Platform: "Node.js". Name: anything.
3. Copy the project's DSN (starts with `https://`).
4. In a terminal in the project folder, run `vercel env add SENTRY_DSN production` and paste the DSN.
5. Run `pnpm run deploy` from a clean `main`.
6. Open the live app, sign in as an administrator, go to People and Access, and click "Send Test Error" under "Error Monitoring".
7. The page should say "The test error was sent to Sentry." If it says "server log only", the DSN is missing or not a valid https address: redo steps 3 to 5.
8. In Sentry, open the project's Issues. "Test error from the admin page" should appear within a minute. Keep "new issue" email on under Alerts.
9. Tick the X.2 box above and in `docs/tasks.md`.

The button sends the same test once a minute at most. It sends no client data.

## Before the first paying client

- [ ] **Upgrade Vercel to a paid plan before taking the first payment.** The free Hobby plan does not allow commercial use.
- [ ] **Decide on the Supabase paid plan.** It removes pausing and includes backups. Check what it includes and costs at that time: <https://supabase.com/pricing>.
- [ ] Check current Vercel prices and limits, including domains: <https://vercel.com/pricing>. Set spending alerts or limits on both accounts.
- [ ] **Design the client plans:** price and what each includes (sites, team seats, export, custom CSS, client text edits). Make sure the income covers Vercel and Supabase.
- [ ] **Choose how clients pay:** invoices by hand, or billing in the app (X.4).
- [ ] **Legal pages and terms:** privacy policy, terms of service, cookie notice if needed, and a data processing agreement if we hold personal data for clients. Get these checked for the countries we sell in.
- [ ] **Agree the exit terms:** what the client gets when they leave (export), and how long we keep their data.
- [ ] **Email sending** works from a verified domain, and its plan covers the expected volume (see "Transactional email" in `deployment.md`).
- [ ] **AI costs:** decide who pays for AI usage (us, or the client with their own key).

## For each client site that goes live

- [ ] Client has approved the site.
- [ ] Client's plan is active and paid.
- [ ] Legal pages are on the site (X.13 adds pages in the editor).
- [ ] Forms send to the right address. Submit one as a test.
- [ ] Fonts, pictures and videos are licensed for the client to use.
- [ ] Note the client's current DNS records before changing anything.
- [ ] Add the domain and give the client the DNS records to set. **Do not change their `MX` or email `TXT` records, or their email can stop working.**
- [ ] Check that the site loads on the domain over HTTPS, with and without `www`.
- [ ] Redirects from the old site's addresses work.
- [ ] Cancel the client's old hosting last, after the new site is confirmed working.

## Not needed for launch

- Plans and billing inside the app (X.4). Can come later.
- Client text edits as a paid feature. They start as opt-in per company (P11.5, P11.6).
- Multiple agencies (D.1 to D.5).
