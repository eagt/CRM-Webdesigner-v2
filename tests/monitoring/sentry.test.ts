import { describe, expect, it, vi } from "vitest";
import { createSentryReporter, parseDsn } from "@/monitoring/sentry";
import type { MonitoringEvent } from "@/monitoring/types";

const DSN = "https://abc123publickey@o4500.ingest.de.sentry.io/4999";
const event: MonitoringEvent = {
  name: "Error",
  message: "boom",
  stack: "Error: boom\n    at f (src/crm/x.ts:1:1)",
  where: "live:load",
  path: "/live/:id",
  level: "error",
};

describe("parseDsn", () => {
  it("reads the key and the envelope address", () => {
    expect(parseDsn(DSN)).toEqual({
      key: "abc123publickey",
      url: "https://o4500.ingest.de.sentry.io/api/4999/envelope/",
    });
  });
  it("refuses an address that is not https, has no key or no number", () => {
    expect(parseDsn("http://k@host/1")).toBeNull();
    expect(parseDsn("https://host/1")).toBeNull();
    expect(parseDsn("https://k@host/")).toBeNull();
    expect(parseDsn("not a url")).toBeNull();
    expect(parseDsn("")).toBeNull();
  });
});

describe("createSentryReporter", () => {
  it("posts one envelope with the event and nothing else about the request", async () => {
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const reporter = createSentryReporter({
      dsn: DSN,
      fetch,
      environment: "production",
      release: "257c56d",
    });
    await reporter.report(event);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://o4500.ingest.de.sentry.io/api/4999/envelope/");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Sentry-Auth"]).toContain("sentry_key=abc123publickey");
    const [head, itemHead, payload] = String(init.body).split("\n");
    expect(JSON.parse(head).event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.parse(itemHead)).toEqual({ type: "event" });
    const body = JSON.parse(payload);
    expect(body.level).toBe("error");
    expect(body.environment).toBe("production");
    expect(body.release).toBe("257c56d");
    expect(body.exception.values[0]).toMatchObject({
      type: "Error",
      value: "boom",
    });
    expect(body.tags).toEqual({ where: "live:load" });
    expect(body.request).toEqual({ url: "/live/:id" });
    expect(body.fingerprint).toEqual(["Error", "live:load", "/live/:id"]);
    // No user, no headers, no cookies, no machine name, no IP.
    expect(body.user).toEqual({ ip_address: null });
    expect(JSON.stringify(body)).not.toMatch(
      /cookie|authorization|server_name/i,
    );
  });

  it("never throws when the service is down, slow or answers an error", async () => {
    const down = createSentryReporter({
      dsn: DSN,
      fetch: async () => {
        throw new Error("offline");
      },
    });
    await expect(down.report(event)).resolves.toBeUndefined();
    const bad = createSentryReporter({
      dsn: DSN,
      fetch: async () => new Response("no", { status: 429 }),
    });
    await expect(bad.report(event)).resolves.toBeUndefined();
  });

  it("gives up after the timeout", async () => {
    const slow = createSentryReporter({
      dsn: DSN,
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          (init?.signal as AbortSignal).addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    });
    await expect(slow.report(event)).resolves.toBeUndefined();
  });
});
