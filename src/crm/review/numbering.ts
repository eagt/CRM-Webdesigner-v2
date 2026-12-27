import type { CommentThread } from "./comments";

/** Permanent numbers belong to comments, including resolved ones. */
export function numberThreads(
  threads: readonly CommentThread[],
): ReadonlyMap<string, number> {
  return new Map(threads.map((thread) => [thread.id, thread.pinNumber]));
}
