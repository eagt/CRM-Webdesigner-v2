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
      companyId: f.company,
      siteId: f.site,
      version: 2,
      body: "Please make this bigger",
    });
    if (!root.ok) throw new Error("no comment");
    const reply = await replyToComment(f.viewers.team, {
      companyId: f.company,
      parentId: root.id,
      body: "Done",
    });
    expect(reply.ok).toBe(true);
    await setCommentResolved(f.viewers.client, {
      companyId: f.company,
      commentId: root.id,
      resolved: true,
    });
    await addNote(f.viewers.admin, { companyId: f.company, body: "A note" });
    await requestReview(f.viewers.team, {
      companyId: f.company,
      siteId: f.site,
      version: 2,
    });
    await decideReview(f.viewers.client, {
      companyId: f.company,
      siteId: f.site,
      version: 2,
      decision: "approved",
    });

    for (const who of ["admin", "team", "client"] as const) {
      const out = await listFeed(f.viewers[who], { companyId: f.company });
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

  it("is 'not found' for a person not on the company, another organisation and a bad id", async () => {
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      expect(await listFeed(f.viewers[who], { companyId: f.company })).toEqual({
        ok: false,
        code: "not_found",
      });
    }
    expect(await listFeed(f.viewers.client, { companyId: "nope" })).toEqual({
      ok: false,
      code: "invalid",
    });
  });

  it("never shows another company's activity", async () => {
    await addNote(f.viewers.admin, {
      companyId: f.companyOff,
      body: "Only on the other company",
    });
    const out = await listFeed(f.viewers.client, { companyId: f.company });
    if (!out.ok) throw new Error("feed failed");
    expect(out.items.some((i) => i.text === "Only on the other company")).toBe(
      false,
    );
  });
});
