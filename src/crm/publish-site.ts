import { z } from "zod";
import { publishBlockers } from "@/spec";
import type { GenerationActor } from "./generation/actor";
import {
  loadSaveRights,
  publishDenialsFor,
  type Denial,
} from "./save-permission";
import { getVersion } from "./site-repository";
import { SiteRepositoryError } from "./sites";

/**
 * Publish and unpublish (P11.1): the server half, as plain functions that take
 * the actor, like `saveVersionFor`. `publish-action.ts` resolves the actor.
 *
 * Publishing is a pointer, not a version: it sets `sites.published_version` to
 * a saved version, unpublishing clears it, and neither writes a spec version.
 * The pointer is written here, by the server with `service_role`: no signed-in
 * person has a write privilege on `sites`, so there is no other path.
 *
 * Who may: `publishDenialsFor` (an administrator, or a team member on the
 * company with `publish`; never a client). What may go live: the gate
 * (`publishBlockers`, `src/spec/publish-check.ts`) runs on the spec of the
 * version being published, for everyone, an administrator too. Unpublishing is
 * never held up by the gate. Who and when is kept on the row
 * (`published_changed_by`, `published_changed_at`): the last time the pointer
 * was set or cleared.
 */

export type PublishOutcome =
  | { ok: true; publishedVersion: number | null }
  | { ok: false; reason: "not-allowed"; denied: Denial[] }
  | { ok: false; reason: "invalid" | "signed-out" | "failed" };

const publishSchema = z.object({
  siteId: z.uuid(),
  version: z.number().int().min(1),
});
const unpublishSchema = z.object({ siteId: z.uuid() });

/** Rights first: the person, then (for publish) the version and the gate. */
async function rightsFor(
  actor: GenerationActor,
  siteId: string,
): Promise<PublishOutcome | null> {
  const loaded = await loadSaveRights(actor.db, {
    organisationId: actor.organisationId,
    siteId,
    userId: actor.authorId,
  });
  if (loaded.kind === "no-member") {
    return { ok: false, reason: "not-allowed", denied: ["unassigned"] };
  }
  // Not in this organisation, or the site or its company is archived.
  if (loaded.kind === "no-site") return { ok: false, reason: "failed" };
  const denied = publishDenialsFor(loaded.rights);
  return denied.length ? { ok: false, reason: "not-allowed", denied } : null;
}

async function setPointer(
  actor: GenerationActor,
  siteId: string,
  version: number | null,
): Promise<PublishOutcome> {
  const written = await actor.db
    .from("sites")
    .update({
      published_version: version,
      published_changed_by: actor.authorId,
      published_changed_at: new Date().toISOString(),
    })
    .eq("id", siteId)
    .eq("organisation_id", actor.organisationId)
    .is("archived_at", null)
    .select("id");
  // 23503: the version is not one of this site's versions.
  if (written.error) {
    return {
      ok: false,
      reason: written.error.code === "23503" ? "invalid" : "failed",
    };
  }
  if (written.data.length !== 1) return { ok: false, reason: "failed" };
  return { ok: true, publishedVersion: version };
}

/** Make `version` the live version of the site. */
export async function publishSiteFor(
  actor: GenerationActor,
  request: unknown,
): Promise<PublishOutcome> {
  const parsed = publishSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { siteId, version } = parsed.data;
  try {
    const refused = await rightsFor(actor, siteId);
    if (refused) return refused;
    const stored = await getVersion(actor.db, {
      organisationId: actor.organisationId,
      siteId,
      version,
    });
    if (publishBlockers(stored.spec).length > 0) {
      return { ok: false, reason: "not-allowed", denied: ["not_ready"] };
    }
    return await setPointer(actor, siteId, version);
  } catch (error) {
    if (error instanceof SiteRepositoryError && error.code === "not_found") {
      return { ok: false, reason: "invalid" };
    }
    return { ok: false, reason: "failed" };
  }
}

/** Take the site down. The versions stay as they are. */
export async function unpublishSiteFor(
  actor: GenerationActor,
  request: unknown,
): Promise<PublishOutcome> {
  const parsed = unpublishSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  try {
    const refused = await rightsFor(actor, parsed.data.siteId);
    if (refused) return refused;
    return await setPointer(actor, parsed.data.siteId, null);
  } catch {
    return { ok: false, reason: "failed" };
  }
}
