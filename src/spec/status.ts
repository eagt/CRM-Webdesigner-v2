import { siteStatusSchema, type SiteStatus } from "./schema";

/**
 * The lifecycle of `meta.status`: draft and in review.
 *
 * Pure rules only. Who may make a move is decided on the server
 * (`src/crm/save-permission.ts`); this says which moves exist.
 *
 *   draft      <-> in_review
 *
 * Going live is not a status (P11.1). It is `sites.published_version`, a pointer
 * to one saved version, so publishing writes no spec version and a live site
 * can be edited without going live. The schema still reads `published`, which
 * earlier builds wrote; a save can no longer move a site into it, and a spec
 * that has it may leave it, to either state. Staying where you are is not a move.
 */
export const SITE_STATUSES = siteStatusSchema.options.filter(
  (status) => status !== "published",
);

/** Is going from `from` to `to` a move the lifecycle has (or no move at all)? */
export function statusMoveAllowed(from: SiteStatus, to: SiteStatus): boolean {
  return from === to || to !== "published";
}
