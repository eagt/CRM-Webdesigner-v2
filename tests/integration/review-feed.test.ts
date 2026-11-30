import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addComment,
  replyToComment,
  setCommentResolved,
} from "@/crm/review/comments";
import { listFeed } from "@/crm/review/feed";
import { addNote } from "@/crm/review/notes";
import { decideReview, requestReview } from "@/crm/review/review-state";
import { ReviewFixture } from "../helpers/review-fixture";

// P6.6: the activity feed, read from what the other screens wrote.

const f = new ReviewFixture();
beforeAll(() => f.setUp({ versions: 2 }));
afterAll(() => f.tearDown());

describe("listFeed", () => {
  it("shows every kind of activity, newest first, with who did it", async () => {
    const root = await addComment(f.viewers.client, {
      projectId: f.project,
      siteId: f.site,
      version: 2,
      body: "Please make this bigger",
    });
    if (!root.ok) throw new Error("no comment");
    const reply = await replyToComment(f.viewers.team, {
      projectId: f.project,
      parentId: root.id,
      body: "Done",
    });
    expect(reply.ok).toBe(true);
    await setCommentResolved(f.viewers.client, {
      projectId: f.project,
      commentId: root.id,
      resolved: true,
    });
    await addNote(f.viewers.admin, { projectId: f.project, body: "A note" });
    await requestReview(f.viewers.team, {
      projectId: f.project,
      siteId: f.site,
      version: 2,
    });
    await decideReview(f.viewers.client, {
      projectId: f.project,
      siteId: f.site,
      version: 2,
      decision: "approved",
    });

    for (const who of ["admin", "team", "client"] as const) {
      const out = await listFeed(f.viewers[who], { projectId: f.project });
      if (!out.ok) throw new Error(`feed failed for ${who}`);
      const kinds = out.items.map((i) => i.kind);
      for (const kind of [
        "comment",
        "reply",
        "resolved",
        "note",
        "review_requested",
        "approved",
        "version",
      ] as const) {
        expect(kinds, `${who} sees ${kind}`).toContain(kind);
      }
      const times = out.items.map((i) => i.createdAt);
      expect([...times].sort().reverse()).toEqual(times);
      const approved = out.items.find((i) => i.kind === "approved");
      expect(approved?.actorRole).toBe("client");
      expect(approved?.version).toBe(2);
      expect(out.items.find((i) => i.kind === "note")?.text).toBe("A note");
    }
  });

  it("is 'not found' for a person not on the project, another organisation and a bad id", async () => {
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      expect(await listFeed(f.viewers[who], { projectId: f.project })).toEqual({
        ok: false,
        code: "not_found",
      });
    }
    expect(await listFeed(f.viewers.client, { projectId: "nope" })).toEqual({
      ok: false,
      code: "invalid",
    });
  });

  it("never shows another project's activity", async () => {
    await addNote(f.viewers.admin, {
      projectId: f.projectOff,
      body: "Only on the other project",
    });
    const out = await listFeed(f.viewers.client, { projectId: f.project });
    if (!out.ok) throw new Error("feed failed");
    expect(out.items.some((i) => i.text === "Only on the other project")).toBe(
      false,
    );
  });
});
