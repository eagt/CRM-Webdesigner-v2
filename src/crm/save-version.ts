import { z } from "zod";
import type { GenerationActor } from "./generation/actor";
import { siteSpecSchema } from "@/spec";
import { getSite, saveSite } from "./site-repository";
import { denialsFor, loadSaveRights, type Denial } from "./save-permission";
import { SiteRepositoryError } from "./sites";
import { fontPathsOf, fontReferencesBelongTo } from "./font-upload";
import { ensureFontFiles } from "./font-cleanup";

/**
 * Saving a version from the editor (P4.7): the server half, as a plain
 * function that takes the actor, like `prepareUploads` (P4.4), so it is tested
 * without a request. `save-version-action.ts` is the server action that
 * resolves the actor and calls it.
 *
 * The organisation and the author come from the actor, never from the request.
 * The save is `saveSite`: validated, stamped, appended as `baseVersion + 1`,
 * refused with `conflict` when the site has moved on. Nothing is overwritten
 * and nothing is deleted.
 */

/** Why a save did not happen. */
export type SaveFailure =
  /** Someone saved a newer version first (P4.10 owns the warning and the merge). */
  | { ok: false; reason: "conflict"; currentVersion: number | null }
  /** The request or the spec was refused. */
  | { ok: false; reason: "invalid" }
  /** The person may not make this change (P5.5); `denied` says which rules. Nothing was written. */
  | { ok: false; reason: "not-allowed"; denied: Denial[] }
  | { ok: false; reason: "signed-out" }
  | { ok: false; reason: "failed" };

export type SaveOutcome = { ok: true; version: number } | SaveFailure;

export const MAX_SUMMARY_LENGTH = 500;

const requestSchema = z.object({
  siteId: z.uuid(),
  baseVersion: z.number().int().min(1),
  summary: z.string().trim().min(1).max(MAX_SUMMARY_LENGTH),
  spec: z.unknown(),
});

export async function saveVersionFor(
  actor: GenerationActor,
  request: unknown,
): Promise<SaveOutcome> {
  const parsed = requestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { siteId, baseVersion, summary, spec } = parsed.data;
  try {
    // What may this person change? Decided from the stored current version and
    // what they send, so it holds whatever client sent it (P5.5).
    const loaded = await loadSaveRights(actor.db, {
      organisationId: actor.organisationId,
      siteId,
      userId: actor.authorId,
    });
    if (loaded.kind === "no-member") {
      return { ok: false, reason: "not-allowed", denied: ["unassigned"] };
    }
    // The site is not in this organisation, or it or its company is archived.
    if (loaded.kind === "no-site") return { ok: false, reason: "failed" };
    const env: Record<string, string | undefined> = process.env;
    const next = siteSpecSchema.safeParse(spec);
    if (
      !next.success ||
      !fontReferencesBelongTo(
        next.data,
        actor.organisationId,
        env.NEXT_PUBLIC_SUPABASE_URL,
      )
    )
      return { ok: false, reason: "invalid" };
    // A font the cleanup (X.20) took out of use comes back, or the save is refused.
    const fonts = fontPathsOf(next.data);
    if (!(await ensureFontFiles(actor.db, actor.organisationId, fonts)))
      return { ok: false, reason: "invalid" };
    // Everyone, an administrator too, is held to the status lifecycle (P11.7).
    const current = await getSite(actor.db, {
      organisationId: actor.organisationId,
      siteId,
    });
    const denied = denialsFor(loaded.rights, current.current.spec, next.data);
    if (denied.length) return { ok: false, reason: "not-allowed", denied };
    const saved = await saveSite(actor.db, {
      organisationId: actor.organisationId,
      siteId,
      baseVersion,
      spec,
      authorId: actor.authorId,
      changeSummary: summary,
    });
    // The cleanup may have run between the check above and the write.
    if (!(await ensureFontFiles(actor.db, actor.organisationId, fonts)))
      return { ok: false, reason: "failed" };
    return { ok: true, version: saved.version };
  } catch (error) {
    if (error instanceof SiteRepositoryError) {
      if (error.code === "conflict") {
        return {
          ok: false,
          reason: "conflict",
          currentVersion: error.currentVersion ?? null,
        };
      }
      if (error.code === "invalid") return { ok: false, reason: "invalid" };
    }
    return { ok: false, reason: "failed" };
  }
}
