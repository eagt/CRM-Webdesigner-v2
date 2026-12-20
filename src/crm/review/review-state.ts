import { z } from "zod";
import type { Role } from "../auth/membership";
import { mayViewCompany } from "../portal/companies";
import type { Viewer } from "../portal/viewer";
import { MAX_REVIEW_NOTE } from "./review-state-limits";

/**
 * Review states (P6.4): the team asks for a review of the latest version of a
 * site; the client (or anyone else on the company) approves it or asks for
 * changes. Every step is recorded per version in `review_events`; a version's
 * state is its latest step. The database holds the rules in a trigger (only
 * the latest version, only the team asks, answers need an open request,
 * changes need a note), so these functions map its refusals to words and
 * never decide anything the trigger would not.
 *
 * Who may: whoever may see the company (`mayViewCompany`) can approve or ask
 * for changes; only an administrator or a team member can request a review.
 * Outcomes never throw.
 */

export type ReviewState =
  "none" | "requested" | "approved" | "changes_requested";
export type ReviewKind = Exclude<ReviewState, "none">;

export type ReviewFailure =
  "invalid" | "not_found" | "not_allowed" | "stale" | "wrong_state" | "failed";
export type ReviewOutcome =
  { ok: true; id: string } | { ok: false; code: ReviewFailure };

export { MAX_REVIEW_NOTE };

const note = z
  .string()
  .transform((text) => text.trim())
  .pipe(z.string().min(1).max(MAX_REVIEW_NOTE));

const requestSchema = z.strictObject({
  companyId: z.uuid(),
  siteId: z.uuid(),
  version: z.number().int().min(1).max(1_000_000),
  note: note.nullable().optional(),
});

const decideSchema = z.strictObject({
  companyId: z.uuid(),
  siteId: z.uuid(),
  version: z.number().int().min(1).max(1_000_000),
  decision: z.enum(["approved", "changes_requested"]),
  note: note.nullable().optional(),
});

async function write(
  viewer: Viewer,
  row: {
    companyId: string;
    siteId: string;
    version: number;
    kind: ReviewKind;
    note: string | null;
  },
): Promise<ReviewOutcome> {
  const site = await viewer.db
    .from("sites")
    .select("id")
    .eq("id", row.siteId)
    .eq("company_id", row.companyId)
    .eq("organisation_id", viewer.organisationId)
    .is("archived_at", null)
    .maybeSingle();
  if (site.error) return { ok: false, code: "failed" };
  if (!site.data) return { ok: false, code: "not_found" };
  const { data, error } = await viewer.db
    .from("review_events")
    .insert({
      organisation_id: viewer.organisationId,
      company_id: row.companyId,
      site_id: row.siteId,
      version: row.version,
      kind: row.kind,
      actor_id: viewer.userId,
      note: row.note,
    })
    .select("id")
    .single();
  if (error) {
    // The trigger's own words say which rule refused.
    if (error.message.includes("review:stale")) {
      return { ok: false, code: "stale" };
    }
    if (error.message.includes("review:role")) {
      return { ok: false, code: "not_allowed" };
    }
    if (error.message.includes("review:state")) {
      return { ok: false, code: "wrong_state" };
    }
    // The version does not exist.
    if (error.code === "23503") return { ok: false, code: "not_found" };
    return { ok: false, code: "failed" };
  }
  return { ok: true, id: data.id };
}

/** Ask for a review of a version (the latest). Administrator or team member only. */
export async function requestReview(
  viewer: Viewer,
  request: unknown,
): Promise<ReviewOutcome> {
  const parsed = requestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  try {
    if (!(await mayViewCompany(viewer, parsed.data.companyId))) {
      return { ok: false, code: "not_found" };
    }
    if (viewer.role === "client") return { ok: false, code: "not_allowed" };
    return await write(viewer, {
      ...parsed.data,
      kind: "requested",
      note: parsed.data.note ?? null,
    });
  } catch {
    return { ok: false, code: "failed" };
  }
}

/** Approve a version that is under review, or ask for changes (with a note). */
export async function decideReview(
  viewer: Viewer,
  request: unknown,
): Promise<ReviewOutcome> {
  const parsed = decideSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const { decision, ...rest } = parsed.data;
  if (decision === "changes_requested" && !rest.note) {
    return { ok: false, code: "invalid" };
  }
  try {
    if (!(await mayViewCompany(viewer, rest.companyId))) {
      return { ok: false, code: "not_found" };
    }
    return await write(viewer, {
      ...rest,
      kind: decision,
      note: rest.note ?? null,
    });
  } catch {
    return { ok: false, code: "failed" };
  }
}

export interface ReviewStep {
  id: string;
  version: number;
  kind: ReviewKind;
  actorId: string;
  actorRole: Role | null;
  note: string | null;
  createdAt: string;
}

export interface ReviewStatus {
  /** The state of `latestVersion`. */
  state: ReviewState;
  latestVersion: number;
  /** Every step of the site, newest first. */
  steps: ReviewStep[];
}

export type ReviewStatusOutcome =
  | { ok: true; status: ReviewStatus }
  | { ok: false; code: "invalid" | "not_found" | "failed" };

/** Steps shown on the screen. */
export const REVIEW_STEPS_LIMIT = 100;

/** The review state of the site's latest version and the steps so far. */
export async function getReviewStatus(
  viewer: Viewer,
  input: { companyId: string; siteId: string; latestVersion: number },
): Promise<ReviewStatusOutcome> {
  if (
    !z.uuid().safeParse(input.companyId).success ||
    !z.uuid().safeParse(input.siteId).success
  ) {
    return { ok: false, code: "invalid" };
  }
  try {
    if (!(await mayViewCompany(viewer, input.companyId))) {
      return { ok: false, code: "not_found" };
    }
    const rows = await viewer.db
      .from("review_events")
      .select("id, version, kind, actor_id, note, created_at, seq")
      .eq("site_id", input.siteId)
      .eq("company_id", input.companyId)
      .eq("organisation_id", viewer.organisationId)
      .order("seq", { ascending: false })
      .limit(REVIEW_STEPS_LIMIT);
    if (rows.error) return { ok: false, code: "failed" };
    const people = [...new Set(rows.data.map((r) => r.actor_id))];
    const roles = new Map<string, Role>();
    if (people.length > 0) {
      const found = await viewer.db
        .from("memberships")
        .select("user_id, role")
        .eq("organisation_id", viewer.organisationId)
        .in("user_id", people);
      if (found.error) return { ok: false, code: "failed" };
      for (const m of found.data) {
        if (m.role === "admin" || m.role === "team" || m.role === "client") {
          roles.set(m.user_id, m.role);
        }
      }
    }
    const isKind = (k: string): k is ReviewKind =>
      k === "requested" || k === "approved" || k === "changes_requested";
    const steps: ReviewStep[] = rows.data
      .filter((r) => isKind(r.kind))
      .map((r) => ({
        id: r.id,
        version: r.version,
        kind: r.kind as ReviewKind,
        actorId: r.actor_id,
        actorRole: roles.get(r.actor_id) ?? null,
        note: r.note,
        createdAt: r.created_at,
      }));
    const state = steps.find((s) => s.version === input.latestVersion)?.kind;
    return {
      ok: true,
      status: {
        state: state ?? "none",
        latestVersion: input.latestVersion,
        steps,
      },
    };
  } catch {
    return { ok: false, code: "failed" };
  }
}
