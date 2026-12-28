# src/pages

Next's Pages Router, used for API routes that import `react-dom/server`: the export (P9.8b) and the public site (P11.2).

**Why here and not in `src/app`:** the export renders the site to HTML with `react-dom/server` (`@/renderer/html`). Next refuses that import in everything under the App Router, route handlers included (it builds with `react-server` conditions, where React ships a stub that throws). A Pages Router API route is plain Node code, so it can import it.

**Belongs here:** thin API routes that call `src/crm/export` and nothing else: read the request, find the person (`viewerFromCookies`, never from the request body), call the function, write the response. No rules and no data access of their own.

**Must not:** hold pages (there are none), or anything that is not an API route.

## Current contents

- `api/export/check.ts` (P9.8b): `POST` JSON `{ companyId, siteId }` gives the check's summary (`CheckExportOutcome`) or why not. Builds the package, sends nothing of it.
- `api/export/download.ts` (P9.8b): `POST` form `companyId`, `siteId`. Builds the package, writes the audit row before sending a byte, then streams the zip. Any failure is a `303` back to the export screen with `?failed=<code>`.

Both refuse a request whose `Origin` is not this site, answer `no-store`, and ship the section CSS (`outputFileTracingIncludes` in `next.config.ts`).

- `api/live/[siteId]/[[...slug]].ts` (P11.2): `GET /live/<site id>/<page>` (a rewrite in `next.config.ts`). Public, no sign-in. Serves the finished HTML of the published version through `src/crm/public-site.ts`; 404 when `PUBLIC_SITES_ENABLED` is not `true`, when nothing is published or when the page does not exist; `no-store` on a 404 or 503, a 30-second CDN cache on a page.
