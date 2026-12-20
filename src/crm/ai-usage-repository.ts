import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import {
  decideLimit,
  RESERVED_TOKENS,
  usageWindows,
  type AiLimits,
  type AiRequestKind,
  type LimitReason,
  type UsageSnapshot,
} from "./ai-limits";

/**
 * The usage log and the limit check (P3.7) over the table `ai_usage` and its
 * two functions (migration `20261127090000_ai_usage.sql`). Nothing else reads
 * or writes that table. Pass a server-side `service_role` client: nothing else
 * can reach it until P5.3, and it must never reach the browser.
 *
 * The log holds counts only (tokens and calls), never a prompt, an answer or
 * generated text.
 *
 * How a request is metered, in order:
 * 1. `reserveAiCall` before the AI is called: checks the limits, writes a row
 *    that says "this is running" (counted at an estimate), checks again, and
 *    gives the row back if a limit was passed in between. Two requests at once
 *    can never both pass: each one commits its own row before it looks for the
 *    other's.
 * 2. `finishAiCall` after, whatever happened: the row gets the tokens and the
 *    calls the request really used. A failed call is billed too, so it is
 *    recorded the same way.
 */

export type UsageErrorCode =
  /** The company or the site is not in this organisation (or the author does not exist). */
  | "not_found"
  /** The database failed, or answered with something unreadable. */
  | "query_failed";

/** Thrown by every function here. The message is safe for a team member; `cause` holds the database error. */
export class UsageError extends Error {
  readonly code: UsageErrorCode;
  constructor(code: UsageErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "UsageError";
    this.code = code;
  }
}

/** What a request used: the same shape as `TokenUsage` in `src/ai`. */
export interface RecordedUsage {
  inputTokens: number;
  outputTokens: number;
  /** Model calls that reached the API and answered. */
  calls: number;
}

export const NO_USAGE: RecordedUsage = {
  inputTokens: 0,
  outputTokens: 0,
  calls: 0,
};

export interface ReserveInput {
  organisationId: string;
  companyId: string;
  /** Known for a rewrite; unknown for a first write (it is given to `finishAiCall`). */
  siteId?: string;
  authorId: string;
  kind: AiRequestKind;
  /** The organisation's own limits (`getOrganisationSettings(...).limits`). */
  limits: AiLimits;
  /** The server's clock: stamps the row and decides the windows. */
  now: Date;
}

export type Reservation =
  { ok: true; id: string } | { ok: false; reason: LimitReason };

type Db = SupabaseClient<Database>;

/** The column ceilings of the table; a value past them would be refused, so it is clamped instead. */
const MAX_TOKENS = 100_000_000;
const MAX_CALLS = 100;

const clamp = (value: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(0, Math.trunc(value))) : 0;

async function snapshot(
  db: Db,
  input: ReserveInput,
  excludeId?: string,
): Promise<UsageSnapshot> {
  const windows = usageWindows(input.now);
  const { data, error } = await db.rpc("ai_usage_snapshot", {
    p_organisation_id: input.organisationId,
    p_day_start: windows.dayStart.toISOString(),
    p_month_start: windows.monthStart.toISOString(),
    p_hour_start: windows.hourStart.toISOString(),
    p_stale_before: windows.staleBefore.toISOString(),
    p_site_id: input.siteId,
    p_exclude_id: excludeId,
  });
  const row = data?.[0];
  if (error || !row) {
    throw new UsageError(
      "query_failed",
      `Could not read the AI usage of organisation ${input.organisationId}${error ? `: ${error.message}` : ""}`,
      error,
    );
  }
  return {
    dayRequests: Number(row.day_requests),
    monthTokens: Number(row.month_tokens),
    siteHourRequests: Number(row.site_hour_requests),
    siteInFlight: Number(row.site_in_flight),
  };
}

/**
 * Ask to spend one request. Returns `{ ok: false, reason }` when a limit is
 * reached (nothing is left behind), or `{ ok: true, id }` with the row that
 * must be finished with `finishAiCall` when the request ends, however it ends.
 *
 * A request that is clearly over a limit writes nothing at all, so a person
 * pressing "try again" against a limit does not grow the table. Only a request
 * that loses a race writes (and cancels) one row.
 */
export async function reserveAiCall(
  db: Db,
  input: ReserveInput,
): Promise<Reservation> {
  const early = decideLimit(await snapshot(db, input), input.limits);
  if (early) return { ok: false, reason: early };

  const { data, error } = await db
    .from("ai_usage")
    .insert({
      organisation_id: input.organisationId,
      company_id: input.companyId,
      site_id: input.siteId ?? null,
      author_id: input.authorId,
      kind: input.kind,
      started_at: input.now.toISOString(),
      reserved_tokens: RESERVED_TOKENS[input.kind],
    })
    .select("id")
    .single();
  if (error || !data) {
    // A foreign key says the company, site or author is not in this organisation.
    if (error?.code === "23503") {
      throw new UsageError(
        "not_found",
        `The company, site or author does not exist in organisation ${input.organisationId}`,
        error,
      );
    }
    throw new UsageError(
      "query_failed",
      `Could not log the AI request${error ? `: ${error.message}` : ""}`,
      error,
    );
  }

  // The same check again, now that this request is on the books. Whoever
  // started at the same moment is visible here if they committed first.
  const late = decideLimit(await snapshot(db, input, data.id), input.limits);
  if (late) {
    try {
      await finishAiCall(db, { id: data.id, usage: NO_USAGE, now: input.now });
    } catch {
      // The row stays "running" and counts its estimate: the safe side.
    }
    return { ok: false, reason: late };
  }
  return { ok: true, id: data.id };
}

export interface FinishInput {
  /** From `reserveAiCall`. */
  id: string;
  /** What the request used, failed calls included (`NO_USAGE` if it never called). */
  usage: RecordedUsage;
  /** Set it when the site was not known at the start (a first write). */
  siteId?: string;
  now: Date;
}

/**
 * Record what a request used. A request with no calls is cancelled: it is kept
 * but no longer counts. A row can be finished once; finishing it again is an
 * error the database refuses.
 */
export async function finishAiCall(db: Db, input: FinishInput): Promise<void> {
  const { error } = await db
    .from("ai_usage")
    .update({
      finished_at: input.now.toISOString(),
      input_tokens: clamp(input.usage.inputTokens, MAX_TOKENS),
      output_tokens: clamp(input.usage.outputTokens, MAX_TOKENS),
      calls: clamp(input.usage.calls, MAX_CALLS),
      ...(input.siteId ? { site_id: input.siteId } : {}),
    })
    .eq("id", input.id);
  if (error) {
    throw new UsageError(
      "query_failed",
      `Could not record the AI usage of request ${input.id}: ${error.message}`,
      error,
    );
  }
}

/** What a set of requests used. */
export interface UsageTotals {
  /** Requests that reached the AI (cancelled ones are left out). */
  requests: number;
  /** Model calls that answered. */
  calls: number;
  inputTokens: number;
  outputTokens: number;
  /**
   * Requests that never reported (the server died, or the log could not be
   * written). Their tokens are unknown and are not in the sums.
   */
  unfinished: number;
}

const EMPTY_TOTALS: UsageTotals = {
  requests: 0,
  calls: 0,
  inputTokens: 0,
  outputTokens: 0,
  unfinished: 0,
};

export interface UsageSummary {
  organisation: UsageTotals;
  /** By company id; a company with no requests in the period is absent. */
  companies: Record<string, UsageTotals>;
}

/**
 * What an organisation used from `from` up to (not including) `to`, in all and
 * per company. For the team's cost view (a later screen) and for checking the
 * limits by hand. Tokens are the real counts of finished requests.
 */
export async function getUsageTotals(
  db: Db,
  input: { organisationId: string; from: Date; to: Date },
): Promise<UsageSummary> {
  const { data, error } = await db.rpc("ai_usage_totals", {
    p_organisation_id: input.organisationId,
    p_from: input.from.toISOString(),
    p_to: input.to.toISOString(),
  });
  if (error || !data) {
    throw new UsageError(
      "query_failed",
      `Could not read the AI usage of organisation ${input.organisationId}${error ? `: ${error.message}` : ""}`,
      error,
    );
  }
  const summary: UsageSummary = {
    organisation: EMPTY_TOTALS,
    companies: {},
  };
  for (const row of data) {
    const totals: UsageTotals = {
      requests: Number(row.requests),
      calls: Number(row.calls),
      inputTokens: Number(row.input_tokens),
      outputTokens: Number(row.output_tokens),
      unfinished: Number(row.unfinished),
    };
    // The row with no company is the whole organisation (`group by rollup`).
    if (row.company_id === null) summary.organisation = totals;
    else summary.companies[row.company_id] = totals;
  }
  return summary;
}
