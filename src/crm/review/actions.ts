"use server";

import { notifyAfterResponse } from "../email/schedule";
import { resolveViewer } from "../portal/viewer";
import {
  addComment,
  replyToComment,
  setCommentResolved,
  type AddOutcome,
  type ResolveOutcome,
} from "./comments";
import { addNote, type AddNoteOutcome } from "./notes";
import {
  decideReview,
  requestReview,
  type ReviewOutcome,
} from "./review-state";

/**
 * The server actions behind the comment form (P6.2) the notes (P6.3) and the review steps (P6.4). A server action is found
 * by its id, not by the page it is shown on, so each one asks who is calling
 * and refuses without a signed-in person before it reads or writes anything.
 * The organisation and the author come from the session, never the request;
 * `comments.ts` checks the project.
 */

const SIGNED_OUT: { ok: false; code: "not_found" } = {
  ok: false,
  code: "not_found",
};

export async function addCommentAction(request: unknown): Promise<AddOutcome> {
  const viewer = await resolveViewer();
  if (!viewer) return SIGNED_OUT;
  const outcome = await addComment(viewer, request);
  if (outcome.ok) notifyAfterResponse({ type: "comment", id: outcome.id });
  return outcome;
}

export async function replyToCommentAction(
  request: unknown,
): Promise<AddOutcome> {
  const viewer = await resolveViewer();
  if (!viewer) return SIGNED_OUT;
  const outcome = await replyToComment(viewer, request);
  if (outcome.ok) notifyAfterResponse({ type: "comment", id: outcome.id });
  return outcome;
}

export async function setCommentResolvedAction(
  request: unknown,
): Promise<ResolveOutcome> {
  const viewer = await resolveViewer();
  if (!viewer) return SIGNED_OUT;
  return setCommentResolved(viewer, request);
}

export async function addNoteAction(request: unknown): Promise<AddNoteOutcome> {
  const viewer = await resolveViewer();
  if (!viewer) return SIGNED_OUT;
  return addNote(viewer, request);
}

export async function requestReviewAction(
  request: unknown,
): Promise<ReviewOutcome> {
  const viewer = await resolveViewer();
  if (!viewer) return SIGNED_OUT;
  const outcome = await requestReview(viewer, request);
  if (outcome.ok) notifyAfterResponse({ type: "review_event", id: outcome.id });
  return outcome;
}

export async function decideReviewAction(
  request: unknown,
): Promise<ReviewOutcome> {
  const viewer = await resolveViewer();
  if (!viewer) return SIGNED_OUT;
  const outcome = await decideReview(viewer, request);
  if (outcome.ok) notifyAfterResponse({ type: "review_event", id: outcome.id });
  return outcome;
}
