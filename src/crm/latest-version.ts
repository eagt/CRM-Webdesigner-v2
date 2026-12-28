import { z } from "zod";
import type { GenerationActor } from "./generation/actor";
import { loadSaveRights } from "./save-permission";
import { listVersions } from "./site-repository";
import { SiteRepositoryError } from "./sites";

/**
 * The newest version number of a site (P4.10): a cheap, read-only question the
 * editor asks on window focus and on a slow timer, to find out early that
 * someone else saved. Plain function over the actor, like `saveVersionFor`
 * (tested without a request); `latest-version-action.ts` is the server action.
 *
 * It reads one row of the history (`listVersions` with a limit of 1) inside
 * the actor's organisation, so another organisation's site is `not-found`,
 * never a number. Inside the organisation the person must be able to see the
 * site's company (an administrator, or a team member or client assigned to
 * it), like the history panel (X.3h): anyone else gets `not-found`, the same
 * answer as for a site that does not exist. It never throws and never
 * writes. The check that actually
 * protects the data is still the repository's `baseVersion` check on save.
 */

export type LatestOutcome =
  | { ok: true; version: number }
  | { ok: false; reason: "invalid" | "not-found" | "signed-out" | "failed" };

const requestSchema = z.object({ siteId: z.uuid() });

export async function latestVersionFor(
  actor: GenerationActor,
  request: unknown,
): Promise<LatestOutcome> {
  const parsed = requestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  try {
    const loaded = await loadSaveRights(actor.db, {
      organisationId: actor.organisationId,
      siteId: parsed.data.siteId,
      userId: actor.authorId,
    });
    if (
      loaded.kind !== "ok" ||
      (loaded.rights.role !== "admin" && !loaded.rights.assigned)
    ) {
      return { ok: false, reason: "not-found" };
    }
    const [newest] = await listVersions(actor.db, {
      organisationId: actor.organisationId,
      siteId: parsed.data.siteId,
      limit: 1,
    });
    return newest
      ? { ok: true, version: newest.version }
      : { ok: false, reason: "not-found" };
  } catch (error) {
    if (error instanceof SiteRepositoryError && error.code === "not_found") {
      return { ok: false, reason: "not-found" };
    }
    return { ok: false, reason: "failed" };
  }
}
