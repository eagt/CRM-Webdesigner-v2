import { describe, expect, it } from "vitest";
import {
  AI_REQUEST_KINDS,
  decideLimit,
  IN_FLIGHT_MS,
  RESERVED_TOKENS,
  usageWindows,
  type AiLimits,
  type UsageSnapshot,
} from "@/crm/ai-limits";
import { DEFAULT_LIMITS } from "@/crm/organisation-settings";

// P3.7: the rules for how much AI an organisation may use. Pure, so every
// boundary is tested here; the counting in the database is tested in
// tests/integration/ai-usage.test.ts.

const iso = (date: Date) => date.toISOString();

describe("usageWindows", () => {
  it("starts the day and the month at midnight UTC", () => {
    const w = usageWindows(new Date("2026-11-27T10:15:30.500Z"));
    expect(iso(w.dayStart)).toBe("2026-11-27T00:00:00.000Z");
    expect(iso(w.monthStart)).toBe("2026-11-01T00:00:00.000Z");
  });

  it("is a rolling hour and a ten-minute in-flight window", () => {
    const now = new Date("2026-11-27T10:15:30.500Z");
    const w = usageWindows(now);
    expect(iso(w.hourStart)).toBe("2026-11-27T09:15:30.500Z");
    expect(now.getTime() - w.staleBefore.getTime()).toBe(IN_FLIGHT_MS);
    expect(IN_FLIGHT_MS).toBe(600_000);
  });

  it("changes day at the exact millisecond of midnight, not before", () => {
    const before = usageWindows(new Date("2026-11-27T23:59:59.999Z"));
    const after = usageWindows(new Date("2026-11-28T00:00:00.000Z"));
    expect(iso(before.dayStart)).toBe("2026-11-27T00:00:00.000Z");
    expect(iso(after.dayStart)).toBe("2026-11-28T00:00:00.000Z");
    // The month did not change with the day.
    expect(iso(after.monthStart)).toBe("2026-11-01T00:00:00.000Z");
  });

  it("changes month at midnight on the first, including across the year and in a leap year", () => {
    expect(
      iso(usageWindows(new Date("2026-12-31T23:59:59.999Z")).monthStart),
    ).toBe("2026-12-01T00:00:00.000Z");
    const january = usageWindows(new Date("2027-01-01T00:00:00.000Z"));
    expect(iso(january.monthStart)).toBe("2027-01-01T00:00:00.000Z");
    expect(iso(january.dayStart)).toBe("2027-01-01T00:00:00.000Z");
    // 2028 is a leap year: the 29th of February exists, and March starts after it.
    expect(
      iso(usageWindows(new Date("2028-02-29T12:00:00.000Z")).dayStart),
    ).toBe("2028-02-29T00:00:00.000Z");
    expect(
      iso(usageWindows(new Date("2028-03-01T00:00:00.000Z")).monthStart),
    ).toBe("2028-03-01T00:00:00.000Z");
  });

  it("does not depend on the server's time zone: a late evening in New York is already tomorrow in UTC", () => {
    // 2026-11-27 23:30 in New York (UTC-5) is 04:30 on the 28th UTC.
    const w = usageWindows(new Date("2026-11-28T04:30:00.000Z"));
    expect(iso(w.dayStart)).toBe("2026-11-28T00:00:00.000Z");
  });
});

describe("decideLimit", () => {
  const limits: AiLimits = {
    aiRequestsPerDay: 5,
    aiTokensPerMonth: 1000,
    aiSiteRequestsPerHour: 3,
  };
  const none: UsageSnapshot = {
    dayRequests: 0,
    monthTokens: 0,
    siteHourRequests: 0,
    siteInFlight: 0,
  };
  const used = (changes: Partial<UsageSnapshot>): UsageSnapshot => ({
    ...none,
    ...changes,
  });

  it("allows a request when nothing is used", () => {
    expect(decideLimit(none, limits)).toBeNull();
  });

  it("allows up to the limit and refuses AT it (requests per day)", () => {
    expect(decideLimit(used({ dayRequests: 4 }), limits)).toBeNull();
    expect(decideLimit(used({ dayRequests: 5 }), limits)).toBe("day");
    expect(decideLimit(used({ dayRequests: 6 }), limits)).toBe("day");
  });

  it("allows up to the limit and refuses AT it (tokens per month)", () => {
    expect(decideLimit(used({ monthTokens: 999 }), limits)).toBeNull();
    expect(decideLimit(used({ monthTokens: 1000 }), limits)).toBe("month");
    expect(decideLimit(used({ monthTokens: 1001 }), limits)).toBe("month");
  });

  it("allows up to the limit and refuses AT it (requests per site per hour)", () => {
    expect(decideLimit(used({ siteHourRequests: 2 }), limits)).toBeNull();
    expect(decideLimit(used({ siteHourRequests: 3 }), limits)).toBe(
      "site_hour",
    );
  });

  it("refuses while another request for the site is running", () => {
    expect(decideLimit(used({ siteInFlight: 1 }), limits)).toBe("busy");
  });

  it("a limit of 0 turns the AI off", () => {
    for (const off of [
      { aiRequestsPerDay: 0 },
      { aiTokensPerMonth: 0 },
      { aiSiteRequestsPerHour: 0 },
    ]) {
      expect(decideLimit(none, { ...limits, ...off })).not.toBeNull();
    }
  });

  it("reports the reason that lasts longest when several apply", () => {
    const everything = used({
      monthTokens: 5000,
      dayRequests: 50,
      siteHourRequests: 50,
      siteInFlight: 2,
    });
    expect(decideLimit(everything, limits)).toBe("month");
    expect(decideLimit({ ...everything, monthTokens: 0 }, limits)).toBe("day");
    expect(
      decideLimit({ ...everything, monthTokens: 0, dayRequests: 0 }, limits),
    ).toBe("site_hour");
    expect(
      decideLimit(
        { ...everything, monthTokens: 0, dayRequests: 0, siteHourRequests: 0 },
        limits,
      ),
    ).toBe("busy");
  });

  it("judges each number on its own: a quiet day does not excuse a spent month", () => {
    expect(
      decideLimit(used({ dayRequests: 0, monthTokens: 1000 }), limits),
    ).toBe("month");
  });

  it("works with the defaults", () => {
    const defaults: AiLimits = DEFAULT_LIMITS;
    expect(decideLimit(used({ dayRequests: 99 }), defaults)).toBeNull();
    expect(decideLimit(used({ dayRequests: 100 }), defaults)).toBe("day");
    expect(decideLimit(used({ monthTokens: 499_999 }), defaults)).toBeNull();
    expect(decideLimit(used({ monthTokens: 500_000 }), defaults)).toBe("month");
    expect(decideLimit(used({ siteHourRequests: 10 }), defaults)).toBe(
      "site_hour",
    );
  });
});

describe("the defaults and the estimates", () => {
  it("the defaults are positive whole numbers inside the database cap", () => {
    for (const key of [
      "aiRequestsPerDay",
      "aiTokensPerMonth",
      "aiSiteRequestsPerHour",
    ] as const) {
      const value = DEFAULT_LIMITS[key];
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThanOrEqual(1_000_000);
    }
  });

  it("reserves an estimate for every kind of request, a section less than a whole site, inside the column range", () => {
    for (const kind of AI_REQUEST_KINDS) {
      expect(RESERVED_TOKENS[kind]).toBeGreaterThan(0);
      expect(RESERVED_TOKENS[kind]).toBeLessThanOrEqual(1_000_000);
    }
    expect(RESERVED_TOKENS.section).toBeLessThan(RESERVED_TOKENS.all);
    expect(RESERVED_TOKENS.create).toBe(RESERVED_TOKENS.all);
  });
});
