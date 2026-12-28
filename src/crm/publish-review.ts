import { z } from "zod";
import type { GenerationActor } from "./generation/actor";
import { loadSaveRights } from "./save-permission";

/**
 * What the publish panel knows about the review of a site (P11.1): the newest
 * version a client approved, and whether the version about to go live still has
 * changes asked for. Review is optional, so this only informs; nothing here
 * can stop a publish (`reviewFinding` in `src/spec`, a warning).
 *
 * Read-only. The person must be on the team or an administrator of the site's
 * company: a client never publishes, so is never told.
 */

export interface ReviewFacts {
  approvedVersion: number | null;
  changesRequested: boolean;
}

export type ReviewNoteOutcome =
  | ({ ok: true } & ReviewFacts)
  | { ok: false; reason: "invalid" | "not-allowed" | "failed" | "signed-out" };

const STEPS = 100;
const requestSchema = z.object({
  siteId: z.uuid(),
  version: z.number().int().min(1),
});

/** From a site's review steps, newest first. */
export function reviewFacts(
  steps: readonly { version: number; kind: string }[],
  version: number,
): ReviewFacts {
  const approved = steps
    .filter((s) => s.kind === "approved")
    .map((s) => s.version);
  const onThis = steps.find((s) => s.version === version);
  return {
    approvedVersion: approved.length ? Math.max(...approved) : null,
    changesRequested: onThis?.kind === "changes_requested",
  };
}

export async function reviewNoteFor(
  actor: GenerationActor,
  request: unknown,
): Promise<ReviewNoteOutcome> {
  const parsed = requestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { siteId, version } = parsed.data;
  try {
    const loaded = await loadSaveRights(actor.db, {
      organisationId: actor.organisationId,
      siteId,
      userId: actor.authorId,
    });
    if (
      loaded.kind !== "ok" ||
      loaded.rights.role === "client" ||
      (loaded.rights.role === "team" && !loaded.rights.assigned)
    ) {
      return { ok: false, reason: "not-allowed" };
    }
    const rows = await actor.db
      .from("review_events")
      .select("version, kind")
      .eq("site_id", siteId)
      .eq("organisation_id", actor.organisationId)
      .order("seq", { ascending: false })
      .limit(STEPS);
    if (rows.error) return { ok: false, reason: "failed" };
    return { ok: true, ...reviewFacts(rows.data, version) };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
