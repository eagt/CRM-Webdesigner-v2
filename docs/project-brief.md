# Webdesigner CRM: Project Brief

## 1. Purpose

An intelligent, modular website builder CRM that removes the friction from web development for businesses.

Users generate a professional, tailored marketing website in minutes, in one of two ways:

- **URL path:** drop in an existing website URL. The AI scrapes and maps it into the site spec.
- **Questionnaire path:** answer a short questionnaire about the business. The AI fills the site spec.

Users then refine copy and layout before launch. The internal team can tweak any site quickly when clients ask for changes. Clients can review their own sites and leave feedback. Clients can leave a paid plan and take everything with them.

**Design principle:** AI speed, with the precision of a tailored CRM.

## 2. Core principles

1. **The site spec is the single source of truth.** One JSON document holds all content, section order, media references and design tokens. The URL scraper, questionnaire, templates and DESIGN.md are only ways to fill or style it.
2. **Nothing a site needs to run depends on our servers.** This keeps export simple and keeps clients free to leave.
3. **Design is constrained by tokens.** Users pick from scales, not raw pixel values. This keeps every site consistent and responsive.
4. **Every change is versioned.** Any edit can be reviewed and undone.

## 3. Recommended stack

| Layer | Choice | Why |
|---|---|---|
| App and renderer | Next.js (TypeScript) | One codebase for the CRM, editor and site renderer. |
| Database, auth, storage | Supabase (Postgres) | Row-level security enforces company and section access in the database. |
| Hosting | Vercel | Simple deploys and preview URLs. |
| AI | Claude API | Maps scraped content to the spec and drafts copy from questionnaire answers. |
| URL scraping | Playwright or Firecrawl | Fetches and parses existing sites. |
| Forms on published sites | Third-party endpoint (Formspree, Basin, Web3Forms) | Keeps forms working after export. |
| Fonts | Google Fonts (curated list) | Free and exportable. |

### Free-plan hosting limits to plan for

The project runs on free plans only (Vercel Hobby, Supabase Free). Sources and details are in `docs/deployment.md`.

- **Supabase pauses a Free project after about a week of low activity.** Resuming is manual (dashboard), and a project paused for over a year is deleted. Once the hosted project holds real data, a scheduled keep-alive must make a real database request every 3 days (task P1.5c). A ping that does not run a database query may not count, so it calls a small `keepalive()` database function.
- **No automatic backups and no database branching on the Free plan.** Previews would share one database. A backup routine (for example a scheduled `pg_dump` kept outside Supabase) and a decision on this are needed before real client data goes in (X.1).

## 4. Users, roles and permissions

### Roles

- **Admin:** runs the account and has full access.
- **Team member:** works on companies they are assigned to, optionally limited to specific sections.
- **Client:** sees only their own companies. Reviews and gives feedback.

### Permissions table

| Capability | Admin | Team member | Client |
|---|---|---|---|
| Scope | All companies | Assigned companies, optionally specific sections | Own companies only |
| View company and preview | Yes | Yes (assigned) | Yes (own) |
| Complete the questionnaire | Yes | Yes (assigned) | Yes (own, when invited) |
| Start AI writing (whole site or one section) | Yes | Yes (assigned) | No |
| Comment and leave notes | Yes | Yes | Yes |
| Approve or request changes | Yes | Yes | Yes |
| Edit content (copy, media) | Yes | Yes, in granted sections | Opt-in: text fields only, goes to pending for team approval |
| Edit design tokens | Yes | If granted | No |
| Add or reorder sections | Yes | If granted | No |
| Delete sections or content | Yes | If granted | **No** |
| Publish or unpublish | Yes | If granted | No |
| Export site and content | Yes | No | Yes, on plan exit (self-serve or requested via admin) |
| Manage users and access | Yes | No | No |
| View version history | Yes | Yes | View only, own companies |
| Restore a previous version | Yes | If granted | No |

### Rules

- Clients never get delete rights. A client deleting a section on a live site is the most likely cause of support work.
- Client text edits are opt-in per company. They land in a pending state, and a team member approves them before they go live.
- Access is enforced with row-level security in Postgres, not only in the UI.

## 5. Site spec outline

```
site
├── meta
│   ├── id, name, language, status (draft / in review; what is live is the site's `published_version` pointer, P11.1)
│   ├── domain, favicon, SEO defaults (title template, description, og image)
│   └── version, updatedAt, updatedBy
├── source
│   ├── origin: "url" | "questionnaire"
│   └── sourceUrl / questionnaireAnswers (kept for re-generation)
├── design
│   ├── template: id or "custom"
│   ├── designMd: optional parsed DESIGN.md guidelines
│   └── tokens
│       ├── colors: primary, secondary, background, text, states (generated from primary)
│       ├── fonts: heading, body (from curated list or uploaded)
│       ├── typeScale: modular scale, fluid sizing
│       ├── spacing: scale (4, 8, 16, 24, 32, 48, 64, 96)
│       └── radius, shadows, button style
├── pages[]
│   ├── slug, title, SEO overrides
│   └── sections[] (ordered)
│       ├── id, type, variant
│       ├── content: typed fields per section type
│       ├── media: references to the media library
│       └── visibility, anchor id
├── mediaLibrary[]
│   └── id, url, alt text, dimensions, credit or licence note
├── galleries[]
│   └── id, items[] (media ids, captions)
├── blog
│   ├── posts[]: slug, title, date, author, tags, excerpt, cover, body (Markdown), status
│   └── settings: posts per page, categories
├── navigation
│   └── header links, footer links
├── forms[]
│   └── id, fields, endpoint URL (third-party), success message
└── redirects[]
    └── from, to (used on export and domain moves)
```

### Core section types (10+)

Hero, About, Services, Features, Pricing, Testimonials, Team, Gallery, FAQ, Contact, Call to action, Footer.

Also supported: **custom sections** (built from allowed blocks) and **media galleries**.

### Blog posts

Treat blog posts as a section type in the spec from day one. Store each post body as Markdown, with structured frontmatter fields (title, date, author, slug, tags, cover image). This makes export easy and keeps editing simple for the team.

## 6. Design system and responsiveness

Design lives in the `design.tokens` block. Section components are built once, mobile-first, and use only those tokens. Templates are preset bundles of tokens plus section variants. An uploaded DESIGN.md is parsed into the same token block and never bypasses the system.

### Standards to build in

- **Spacing:** 8px grid (4px for fine detail) with a fixed scale.
- **Breakpoints:** base layer below 640px, then 640, 768, 1024, 1280 and 1536px. Mobile-first.
- **Small screens:** the base layer is fluid and covers about 320px up to 639px. Test every section at 320, 360, 390 and 430px. An optional 480px breakpoint can handle cases such as a gallery moving from one to two columns.
- **Type:** modular scale with fluid sizing (`clamp()`). Body text at least 16px.
- **Layout:** max content width about 1200px. Images use responsive sizes.
- **Accessibility (WCAG 2.2 AA):** text contrast of at least 4.5:1, touch targets of at least 44px, visible focus states.

### Where the system asks for design choices

- **Questionnaire step "Brand style":** logo, brand colours, font mood (modern, classic, playful) and an optional named font.
- **URL path:** the AI extracts existing colours and fonts, and the user confirms or edits them.
- **Fonts:** a curated list with heading and body pairings. Custom uploads are optional.
- **Colours:** the user picks one primary colour, and the system generates the full palette.

### Safeguards

- **Contrast check:** if a chosen colour fails AA, the system adjusts the shade or warns before publishing.
- **No free-form overrides in the editor:** users choose from the scales. A pro-only custom CSS option can come later.
- **Previews:** phone, tablet and desktop previews in the editor, plus automated screenshot tests at each breakpoint before publishing.

## 7. Export (client exit)

Because sites are rendered from the spec, export is a small feature if the principles above are followed.

### Export package

- **Static site:** HTML, CSS and assets that run on any host.
- **Spec JSON:** the full site spec.
- **Blog:** one Markdown file per post with frontmatter, plus a single JSON or CSV file for database import.
- **Images folder:** all media, with links updated to match.
- **Redirect map:** old URLs to new URLs, so a domain move does not lose search rankings.
- **Comments (if the blog offers them):** a separate JSON file. Alternatively, use a third-party comment service.

### Known limits to plan for

- **Forms:** anything that needs our servers will not work after export, so forms must post to third-party endpoints. The client changes the endpoint URL to their own account later.
- **Fonts and stock media:** licences may not transfer. Use Google Fonts and licence-checked media.
- **Domain and DNS:** the client needs guidance moving their domain.
- **Target platform quirks:** each platform formats imports slightly differently. We supply standard files.

## 8. Suggested build order

1. **Site spec schema** and versioning.
2. **Design token layer** and 3 to 4 core section components, mobile-first.
3. **Questionnaire path:** questionnaire → AI fills spec → one template renders it.
4. **Editor:** section reorder, copy editing, device previews.
5. **Auth and roles:** admin, team member and client, with row-level security.
6. **Client review:** comments, notes, approve or request changes.
7. **URL scraping path** mapping into the spec.
8. **Remaining section types:** custom sections, galleries, blog.
9. **Export package.**
10. **More templates and DESIGN.md support.**
11. **Publishing, domains and the optional client text-edit workflow.**

## 9. Open questions

- Is the CRM sold as a service to the team's clients only, or opened to other agencies later? This affects how organisations and billing are modelled.
- What does each paid plan cost and unlock (number of sites, team seats, export, custom CSS)? To be designed later; does not block Phase 11.

### Decided (X.1, owner, 2026-12-17)

- **Hosting:** published sites are hosted by us by default, with the client's own domain pointed at them. A client who wants their own hosting gets the export.
- **Client text edits:** opt-in per company for now. They can become a plan feature later.
- **Paid plans:** yes, designed later. Sites are previewed on the free plans; Vercel is upgraded before the first payment is taken, and client payments fund paid Vercel and Supabase.

The checklist for this is in `docs/going_live.md`.