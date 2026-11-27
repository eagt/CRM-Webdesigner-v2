import type { OrganisationLimits } from "./organisation-settings";

/**
 * The rules for how much AI an organisation may use (P3.7). Pure: no database,
 * no clock of its own, so every boundary is unit-tested. The numbers come from
 * the organisation's `limits` (`organisation-settings.ts`); the counting is
 * `ai-usage-repository.ts`.
 *
 * The three limits, and why each exists:
 * - `aiRequestsPerDay`: requests by the whole organisation in the current UTC
 *   day. Stops a loop or a pasted-in script from spending all day.
 * - `aiTokensPerMonth`: tokens used by the whole organisation in the current
 *   UTC month. The real cost limit: the API is billed per token.
 * - `aiSiteRequestsPerHour`: requests for one site in the last 60 minutes.
 *   Stops "write it again" from being pressed forty times on one section.
 * Plus one rule that is not a number: one request at a time per site.
 *
 * What counts as a request: one generation request (a whole site or one
 * section) that reached the AI, however it ended. A request that was refused
 * or failed before any call was made is not counted. A limit of 0 turns the AI
 * off for that organisation.
 *
 * A limit is "reached" when the usage so far is AT it: with a day limit of 100,
 * the 100th request is allowed and the 101st is not; with a month limit of
 * 500,000 tokens, a request that starts at 499,999 is allowed and may finish a
 * little over (by the size of that one request), but the next one is refused.
 */

export const AI_REQUEST_KINDS = ["create", "all", "section"] as const;
export type AiRequestKind = (typeof AI_REQUEST_KINDS)[number];

/** The limits this task reads, out of the organisation's settings. */
export type AiLimits = Pick<
  OrganisationLimits,
  "aiRequestsPerDay" | "aiTokensPerMonth" | "aiSiteRequestsPerHour"
>;

/**
 * What a request that is still running counts as, in tokens, until it reports
 * the real number. About three times what a normal request uses, so a few
 * requests at once cannot run far past the monthly limit. An estimate, never
 * shown to anyone.
 */
export const RESERVED_TOKENS: Record<AiRequestKind, number> = {
  create: 12_000,
  all: 12_000,
  section: 4_000,
};

/**
 * A request that has not finished after this long is taken to have died (a
 * server function stops long before: Vercel Hobby allows 300 s). It no longer
 * blocks the site, but it still counts its reserved tokens.
 */
export const IN_FLIGHT_MS = 10 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;

export interface UsageWindows {
  /** 00:00 UTC today. */
  dayStart: Date;
  /** 00:00 UTC on the first of this month. */
  monthStart: Date;
  /** 60 minutes ago (a rolling hour). */
  hourStart: Date;
  /** A request still running that started before this is taken to have died. */
  staleBefore: Date;
}

/** The windows for a moment in time. Days and months are UTC, so they do not move with a server's time zone. */
export function usageWindows(now: Date): UsageWindows {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return {
    dayStart: new Date(Date.UTC(year, month, now.getUTCDate())),
    monthStart: new Date(Date.UTC(year, month, 1)),
    hourStart: new Date(now.getTime() - HOUR_MS),
    staleBefore: new Date(now.getTime() - IN_FLIGHT_MS),
  };
}

/** What has been used already, not counting the request being checked. */
export interface UsageSnapshot {
  /** Requests by the organisation since the start of the UTC day. */
  dayRequests: number;
  /** Tokens by the organisation since the start of the UTC month. */
  monthTokens: number;
  /** Requests for this site in the last hour (0 when the site is not known yet). */
  siteHourRequests: number;
  /** Requests for this site that are still running and have not died. */
  siteInFlight: number;
}

export type LimitReason = "month" | "day" | "site_hour" | "busy";

/**
 * Whether one more request may start, and if not, why. When several reasons
 * apply the one that lasts longest is reported (month, then day, then hour,
 * then busy), so a person is never told "try again in a moment" when it will
 * not work.
 */
export function decideLimit(
  used: UsageSnapshot,
  limits: AiLimits,
): LimitReason | null {
  if (used.monthTokens >= limits.aiTokensPerMonth) return "month";
  if (used.dayRequests >= limits.aiRequestsPerDay) return "day";
  if (used.siteHourRequests >= limits.aiSiteRequestsPerHour) return "site_hour";
  if (used.siteInFlight > 0) return "busy";
  return null;
}
