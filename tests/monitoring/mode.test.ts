import { describe, expect, it } from "vitest";
import { monitoringMode } from "@/monitoring";

// X.2: the admin test button must say where the error went.
describe("monitoringMode", () => {
  it("is sentry for a valid https DSN", () => {
    expect(
      monitoringMode({ SENTRY_DSN: "https://abc@o1.ingest.sentry.io/42" }),
    ).toBe("sentry");
  });
  it("is log when the DSN is missing, empty or not valid", () => {
    expect(monitoringMode({})).toBe("log");
    expect(monitoringMode({ SENTRY_DSN: "  " })).toBe("log");
    expect(monitoringMode({ SENTRY_DSN: "http://abc@host/1" })).toBe("log");
    expect(monitoringMode({ SENTRY_DSN: "nonsense" })).toBe("log");
  });
});
