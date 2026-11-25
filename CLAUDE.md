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

## Coding rules

- TypeScript strict mode. No `any` without a comment explaining why.
- Validate the spec with a Zod schema at every boundary (API input, DB read/write, AI output, import/export).
- Section components are mobile-first, use only design tokens, and meet WCAG 2.2 AA.
- Access control is enforced with Supabase row-level security, not only in the UI.
- Clients can never delete content.
- Never commit secrets. Use `.env` files and keep `.env` in `.gitignore`.
- Small commits with clear messages. Work in the order of the build order in the brief (section 8).

## Commands

Placeholders. Fill in real commands once the project is scaffolded.

```
install: TODO
dev:     TODO
build:   TODO
test:    TODO
lint:    TODO
```
