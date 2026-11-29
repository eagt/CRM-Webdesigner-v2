import { beforeEach, describe, expect, it, vi } from "vitest";

// P6.2: a server action is found by its id, not by the page it is shown on, so
// each one must refuse for a person who is not signed in before it touches
// anything.

const mocks = vi.hoisted(() => ({
  resolveViewer: vi.fn(),
  addComment: vi.fn(),
  replyToComment: vi.fn(),
  setCommentResolved: vi.fn(),
}));

vi.mock("@/crm/portal/viewer", () => ({ resolveViewer: mocks.resolveViewer }));
vi.mock("@/crm/review/comments", () => ({
  addComment: mocks.addComment,
  replyToComment: mocks.replyToComment,
  setCommentResolved: mocks.setCommentResolved,
}));

import {
  addCommentAction,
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
    ]) {
      expect(await action({ anything: true })).toEqual({
        ok: false,
        code: "not_found",
      });
    }
    expect(mocks.addComment).not.toHaveBeenCalled();
    expect(mocks.replyToComment).not.toHaveBeenCalled();
    expect(mocks.setCommentResolved).not.toHaveBeenCalled();
  });

  it("hand the signed-in person and the request to the function, and nothing else", async () => {
    const viewer = { organisationId: "o", userId: "u", role: "client" };
    mocks.resolveViewer.mockResolvedValue(viewer);
    mocks.addComment.mockResolvedValue({ ok: true, id: "a" });
    mocks.replyToComment.mockResolvedValue({ ok: true, id: "b" });
    mocks.setCommentResolved.mockResolvedValue({ ok: true });
    const request = { projectId: "p", organisationId: "FORGED" };
    expect(await addCommentAction(request)).toEqual({ ok: true, id: "a" });
    expect(await replyToCommentAction(request)).toEqual({ ok: true, id: "b" });
    expect(await setCommentResolvedAction(request)).toEqual({ ok: true });
    expect(mocks.addComment).toHaveBeenCalledWith(viewer, request);
    expect(mocks.replyToComment).toHaveBeenCalledWith(viewer, request);
    expect(mocks.setCommentResolved).toHaveBeenCalledWith(viewer, request);
  });
});
