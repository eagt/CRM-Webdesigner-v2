import { beforeEach, describe, expect, it, vi } from "vitest";

// P6.2: a server action is found by its id, not by the page it is shown on, so
// each one must refuse for a person who is not signed in before it touches
// anything.

const mocks = vi.hoisted(() => ({
  resolveViewer: vi.fn(),
  addComment: vi.fn(),
  replyToComment: vi.fn(),
  setCommentResolved: vi.fn(),
  addNote: vi.fn(),
  requestReview: vi.fn(),
  decideReview: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@/crm/email/schedule", () => ({
  notifyAfterResponse: mocks.notify,
}));

vi.mock("@/crm/portal/viewer", () => ({ resolveViewer: mocks.resolveViewer }));
vi.mock("@/crm/review/comments", () => ({
  addComment: mocks.addComment,
  replyToComment: mocks.replyToComment,
  setCommentResolved: mocks.setCommentResolved,
}));

vi.mock("@/crm/review/notes", () => ({ addNote: mocks.addNote }));
vi.mock("@/crm/review/review-state", () => ({
  requestReview: mocks.requestReview,
  decideReview: mocks.decideReview,
}));

import {
  addCommentAction,
  addNoteAction,
  decideReviewAction,
  requestReviewAction,
  replyToCommentAction,
  setCommentResolvedAction,
} from "@/crm/review/actions";

beforeEach(() => vi.clearAllMocks());

describe("the comment actions", () => {
  it("refuse a visitor and call nothing", async () => {
    mocks.resolveViewer.mockResolvedValue(null);
    for (const action of [
      addCommentAction,
      replyToCommentAction,
      setCommentResolvedAction,
      addNoteAction,
      requestReviewAction,
      decideReviewAction,
    ]) {
      expect(await action({ anything: true })).toEqual({
        ok: false,
        code: "not_found",
      });
    }
    expect(mocks.addComment).not.toHaveBeenCalled();
    expect(mocks.replyToComment).not.toHaveBeenCalled();
    expect(mocks.setCommentResolved).not.toHaveBeenCalled();
    expect(mocks.addNote).not.toHaveBeenCalled();
    expect(mocks.requestReview).not.toHaveBeenCalled();
    expect(mocks.decideReview).not.toHaveBeenCalled();
  });

  it("hand the signed-in person and the request to the function, and nothing else", async () => {
    const viewer = { organisationId: "o", userId: "u", role: "client" };
    mocks.resolveViewer.mockResolvedValue(viewer);
    mocks.addComment.mockResolvedValue({ ok: true, id: "a" });
    mocks.replyToComment.mockResolvedValue({ ok: true, id: "b" });
    mocks.setCommentResolved.mockResolvedValue({ ok: true });
    mocks.addNote.mockResolvedValue({ ok: true, id: "c" });
    mocks.requestReview.mockResolvedValue({ ok: true, id: "d" });
    mocks.decideReview.mockResolvedValue({ ok: true, id: "e" });
    const request = { projectId: "p", organisationId: "FORGED" };
    expect(await addCommentAction(request)).toEqual({ ok: true, id: "a" });
    expect(await replyToCommentAction(request)).toEqual({ ok: true, id: "b" });
    expect(await setCommentResolvedAction(request)).toEqual({ ok: true });
    expect(await addNoteAction(request)).toEqual({ ok: true, id: "c" });
    expect(await requestReviewAction(request)).toEqual({ ok: true, id: "d" });
    expect(await decideReviewAction(request)).toEqual({ ok: true, id: "e" });
    expect(mocks.requestReview).toHaveBeenCalledWith(viewer, request);
    expect(mocks.decideReview).toHaveBeenCalledWith(viewer, request);
    expect(mocks.addNote).toHaveBeenCalledWith(viewer, request);
    expect(mocks.addComment).toHaveBeenCalledWith(viewer, request);
    expect(mocks.replyToComment).toHaveBeenCalledWith(viewer, request);
    expect(mocks.setCommentResolved).toHaveBeenCalledWith(viewer, request);
  });
});

describe("the email after a saved step (P6.5)", () => {
  const cases = [
    ["addComment", addCommentAction, "comment"],
    ["replyToComment", replyToCommentAction, "comment"],
    ["requestReview", requestReviewAction, "review_event"],
    ["decideReview", decideReviewAction, "review_event"],
  ] as const;

  it.each(cases)(
    "%s queues a notification for what it saved",
    async (fn, action, type) => {
      mocks.resolveViewer.mockResolvedValue({ userId: "u" });
      mocks[fn].mockResolvedValue({ ok: true, id: "row-1" });
      await action({});
      expect(mocks.notify).toHaveBeenCalledWith({ type, id: "row-1" });
    },
  );

  it.each(cases)(
    "%s sends nothing when it saved nothing",
    async (fn, action) => {
      mocks.resolveViewer.mockResolvedValue({ userId: "u" });
      mocks[fn].mockResolvedValue({ ok: false, code: "failed" });
      await action({});
      expect(mocks.notify).not.toHaveBeenCalled();
    },
  );

  it("resolving a comment and adding a note send nothing", async () => {
    mocks.resolveViewer.mockResolvedValue({ userId: "u" });
    mocks.setCommentResolved.mockResolvedValue({ ok: true });
    mocks.addNote.mockResolvedValue({ ok: true, id: "n" });
    await setCommentResolvedAction({});
    await addNoteAction({});
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});
