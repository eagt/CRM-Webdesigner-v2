import { createSentryReporter, parseDsn } from "./sentry";
import { eventFromError } from "./scrub";
import type { ErrorContext, ErrorReporter, MonitoringEvent } from "./types";

export type { ErrorContext, ErrorReporter, MonitoringEvent } from "./types";

// Free quota guard (Sentry Developer: 5,000 errors a month): one problem is
// sent once a minute, and one server instance sends at most 60 an hour.
const DEDUPE_MS = 60_000;
const HOUR_MS = 3_600_000;
const HOUR_CAP = 60;

/** The local adapter: one JSON line in the server log (Vercel keeps it). */
export const logReporter: ErrorReporter = {
  async report(event: MonitoringEvent) {
    console.error(JSON.stringify({ monitoring: true, ...event }));
  },
};

type Options = { adapter: ErrorReporter; now?: () => number };

export function createReporter({ adapter, now = Date.now }: Options) {
  const seen = new Map<string, number>();
  let hourStart = now();
  let sentThisHour = 0;
  return {
    /** Never throws and never waits for long. */
    async reportError(error: unknown, context: ErrorContext = {}) {
      try {
        const event = eventFromError(error, context);
        const t = now();
        if (t - hourStart >= HOUR_MS) {
          hourStart = t;
          sentThisHour = 0;
        }
        const key = [event.name, event.message, event.where, event.path].join(
          "|",
        );
        const last = seen.get(key);
        if (last !== undefined && t - last < DEDUPE_MS) return;
        if (sentThisHour >= HOUR_CAP) return;
        seen.set(key, t);
        if (seen.size > 500) seen.delete(seen.keys().next().value as string);
        sentThisHour += 1;
        await adapter.report(event);
      } catch {
        // Monitoring must never break the request it is watching.
      }
    },
  };
}

type Env = Record<string, string | undefined>;

/** Where `reportError` sends: "sentry" for a valid https `SENTRY_DSN`, else "log". */
export function monitoringMode(env: Env): "sentry" | "log" {
  const dsn = env.SENTRY_DSN?.trim();
  return dsn && parseDsn(dsn) ? "sentry" : "log";
}

/** Sentry when `SENTRY_DSN` is a valid https address, else the log. */
export function reporterFromEnv(env: Env, fetchImpl?: typeof fetch) {
  const dsn = env.SENTRY_DSN?.trim();
  const adapter =
    dsn && parseDsn(dsn)
      ? createSentryReporter({
          dsn,
          fetch: fetchImpl,
          environment: env.VERCEL_ENV ?? env.NODE_ENV,
          release: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12),
        })
      : logReporter;
  return createReporter({ adapter });
}

let shared: ReturnType<typeof createReporter> | undefined;

/** Report a failure from server code. Safe to call anywhere; never throws. */
export function reportError(error: unknown, context: ErrorContext = {}) {
  shared ??= reporterFromEnv(process.env);
  return shared.reportError(error, context);
}
