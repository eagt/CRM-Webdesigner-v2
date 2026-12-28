import { randomUUID } from "node:crypto";
import type { ErrorReporter, MonitoringEvent } from "./types";

// X.2: a Sentry adapter with no SDK. The SDK reads requests, headers and
// users on its own; this sends only the scrubbed `MonitoringEvent`.
// Sentry's Developer plan is free (one user, 5,000 errors a month,
// 30 days kept): https://sentry.io/pricing/

export type Dsn = { key: string; url: string };

/** `https://<key>@<host>/<number>` to the envelope address. https only. */
export function parseDsn(raw: string): Dsn | null {
  try {
    const u = new URL(raw);
    const number = u.pathname.replace(/^\/+|\/+$/g, "");
    if (u.protocol !== "https:" || !u.username || !/^\d+$/.test(number)) {
      return null;
    }
    return {
      key: decodeURIComponent(u.username),
      url: `https://${u.host}/api/${number}/envelope/`,
    };
  } catch {
    return null;
  }
}

type Options = {
  dsn: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  environment?: string;
  release?: string;
};

export function createSentryReporter(options: Options): ErrorReporter {
  const dsn = parseDsn(options.dsn);
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 3000;
  return {
    async report(event: MonitoringEvent) {
      if (!dsn) return;
      try {
        const eventId = randomUUID().replace(/-/g, "");
        const payload = {
          event_id: eventId,
          timestamp: Date.now() / 1000,
          platform: "node",
          level: event.level,
          environment: options.environment,
          release: options.release,
          exception: {
            values: [
              {
                type: event.name,
                value: event.message,
              },
            ],
          },
          ...(event.stack ? { extra: { stack: event.stack } } : {}),
          tags: {
            ...(event.where ? { where: event.where } : {}),
            ...(event.digest ? { digest: event.digest } : {}),
          },
          ...(event.path ? { request: { url: event.path } } : {}),
          fingerprint: [event.name, event.where ?? "", event.path ?? ""],
          // No user, and the sender's address is not stored.
          user: { ip_address: null },
          sdk: { name: "crm-webdesigner.monitoring", version: "1" },
        };
        const body = [
          JSON.stringify({
            event_id: eventId,
            sent_at: new Date().toISOString(),
          }),
          JSON.stringify({ type: "event" }),
          JSON.stringify(payload),
        ].join("\n");
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          await doFetch(dsn.url, {
            method: "POST",
            headers: {
              "Content-Type": "application/x-sentry-envelope",
              "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=crm-webdesigner/1, sentry_key=${dsn.key}`,
            },
            body,
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Monitoring must never break the request it is watching.
      }
    },
  };
}
