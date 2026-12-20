import type { CommentThread } from "./comments";

/**
 * The number of each open comment: the ones with a point are numbered in
 * order, which is the number of their pin on the review page; the ones about
 * the whole site (no point) follow. Resolved comments have none.
 */
export function numberThreads(
  threads: readonly CommentThread[],
): ReadonlyMap<string, number> {
  const open = threads.filter((t) => t.resolvedAt === null);
  const pinned = open.filter((t) => t.sectionId !== null && t.point !== null);
  const rest = open.filter((t) => !pinned.includes(t));
  return new Map([...pinned, ...rest].map((t, i) => [t.id, i + 1]));
}
