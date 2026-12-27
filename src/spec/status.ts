import { siteStatusSchema, type SiteStatus } from "./schema";

/**
 * The lifecycle of `meta.status` (P11.7): draft, in review, published.
 *
 * Pure rules only. Who may make a move is decided on the server
 * (`src/crm/save-permission.ts`); this says which moves exist.
 *
 *   draft      -> in_review, published
 *   in_review  -> draft (changes asked for, or withdrawn), published
 *   published  -> draft (unpublish)
 *
 * A live site never goes straight back to review: unpublish it first. Staying
 * where you are is not a move.
 */
export const SITE_STATUSES = siteStatusSchema.options;

const MOVES: Record<SiteStatus, readonly SiteStatus[]> = {
  draft: ["in_review", "published"],
  in_review: ["draft", "published"],
  published: ["draft"],
};

/** Is going from `from` to `to` a move the lifecycle has (or no move at all)? */
export function statusMoveAllowed(from: SiteStatus, to: SiteStatus): boolean {
  return from === to || MOVES[from].includes(to);
}

/** Does the move publish or unpublish the site? Those need the publish right. */
export function involvesPublishing(from: SiteStatus, to: SiteStatus): boolean {
  return from !== to && (from === "published" || to === "published");
}
