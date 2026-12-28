# src/monitoring

Error monitoring for our own servers (X.2): turn a failure into a small, scrubbed event and send it to one place.

**Principle:** an exported site must run without our servers. Monitoring runs on our servers only; `spec`, `sections`, `renderer` and `export` never import it (enforced by lint), so nothing of it can reach an export.

**Belongs here:** the event type and the adapter interface (`types.ts`), the scrubbing that decides what may leave (`scrub.ts`), the Sentry adapter (`sentry.ts`), and the reporter with its limits and the choice of adapter (`index.ts`).

**Must not:** import from any other `src/` folder (enforced by lint); send a request, header, cookie, user, IP, spec content, client text or secret; throw (a reporter swallows its own failures); be called in the browser; be called by tests with a real address (tests pass a fake `fetch`).

## How it works

- `reportError(error, { where, path, digest })` from server code. `where` is a short fixed label (`live:load-published-site`), never built from user input.
- `eventFromError` keeps: error class, message, stack, `where`, route and digest. Messages lose emails, address queries and logins, ids, JWTs, long key-like strings and long quoted text; stacks lose absolute folders; routes lose the query and show ids as `:id`. A thrown non-Error is reported by its type only.
- Adapter: `SENTRY_DSN` set to a valid https address sends to Sentry (`sentry.ts`, plain `fetch`, no SDK: an SDK reads requests and users on its own). Not set, or not valid: one JSON line in the server log. Nothing else to switch on locally.
- Limits (the free quota): the same problem is sent once a minute; one server instance sends at most 60 an hour. Both are per instance, in memory.
- Automatic: `src/instrumentation.ts` (`onRequestError`) reports every error Next.js catches in a page, route, action or Pages Router API route. Nothing is read from the request except its path.
- Not covered: errors in the browser (no browser SDK, on purpose: it would send from the visitor's machine), and errors a route catches itself (it calls `reportError`; the `/live` 503 does).
