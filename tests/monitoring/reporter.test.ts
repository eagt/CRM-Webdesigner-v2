import { describe, expect, it, vi } from "vitest";
import { createReporter, reporterFromEnv } from "@/monitoring";
import type { ErrorReporter } from "@/monitoring/types";

function spy(): ErrorReporter & { events: unknown[] } {
  const events: unknown[] = [];
  return {
    events,
    report: async (e) => {
      events.push(e);
    },
  };
}

describe("createReporter", () => {
  it("scrubs before the adapter sees anything", async () => {
    const adapter = spy();
    const r = createReporter({ adapter });
    await r.reportError(new Error("mail a@b.com"), { where: "x" });
    expect(adapter.events).toHaveLength(1);
    expect(JSON.stringify(adapter.events)).not.toContain("a@b.com");
  });

  it("sends the same problem once a minute", async () => {
    let now = 0;
    const adapter = spy();
    const r = createReporter({ adapter, now: () => now });
    await r.reportError(new Error("same"), { where: "x" });
    await r.reportError(new Error("same"), { where: "x" });
    now = 30_000;
    await r.reportError(new Error("same"), { where: "x" });
    expect(adapter.events).toHaveLength(1);
    now = 61_000;
    await r.reportError(new Error("same"), { where: "x" });
    expect(adapter.events).toHaveLength(2);
  });

  it("sends at most 60 events an hour from one instance, to protect the free quota", async () => {
    let now = 0;
    const adapter = spy();
    const r = createReporter({ adapter, now: () => now });
    for (let i = 0; i < 100; i++) {
      now += 1;
      await r.reportError(new Error(`distinct ${"abcdefghij"[i % 10]}${i}`), {
        where: `w${i}`,
      });
    }
    expect(adapter.events).toHaveLength(60);
    now += 3_600_001;
    await r.reportError(new Error("later"), { where: "z" });
    expect(adapter.events).toHaveLength(61);
  });

  it("never throws, even when the adapter does", async () => {
    const r = createReporter({
      adapter: {
        report: async () => {
          throw new Error("adapter broke");
        },
      },
    });
    await expect(r.reportError(new Error("x"), {})).resolves.toBeUndefined();
  });
});

describe("reporterFromEnv", () => {
  it("writes one JSON line to the log when no DSN is set", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = reporterFromEnv({});
    await r.reportError(new Error("local problem"), { where: "w" });
    expect(log).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(log.mock.calls[0][0]));
    expect(line).toMatchObject({ monitoring: true, message: "local problem" });
    log.mockRestore();
  });

  it("uses the DSN when set, and the log when the DSN is not valid", async () => {
    const fetch = vi.fn(async () => new Response("{}"));
    const r = reporterFromEnv(
      {
        SENTRY_DSN: "https://k@o1.ingest.sentry.io/2",
        VERCEL_ENV: "production",
      },
      fetch,
    );
    await r.reportError(new Error("remote"), {});
    expect(fetch).toHaveBeenCalledTimes(1);

    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const bad = reporterFromEnv({ SENTRY_DSN: "nonsense" }, fetch);
    await bad.reportError(new Error("fallback"), {});
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
