import { describe, expect, it } from "vitest";
import {
  SITE_STATUSES,
  involvesPublishing,
  statusMoveAllowed,
  type SiteStatus,
} from "@/spec";

// P11.7: the lifecycle of `meta.status`. A pure table, so every pair is named.

const ALLOWED: Record<SiteStatus, SiteStatus[]> = {
  draft: ["in_review", "published"],
  in_review: ["draft", "published"],
  published: ["draft"],
};

describe("the status lifecycle", () => {
  it("lists the three states in order", () => {
    expect(SITE_STATUSES).toEqual(["draft", "in_review", "published"]);
  });

  for (const from of ["draft", "in_review", "published"] as const) {
    for (const to of ["draft", "in_review", "published"] as const) {
      const ok = from === to || ALLOWED[from].includes(to);
      it(`${from} to ${to} is ${ok ? "allowed" : "refused"}`, () => {
        expect(statusMoveAllowed(from, to)).toBe(ok);
      });
    }
  }

  it("a live site goes back to draft before it can be reviewed again", () => {
    expect(statusMoveAllowed("published", "in_review")).toBe(false);
  });

  it("only a move to or from published is publishing", () => {
    expect(involvesPublishing("draft", "in_review")).toBe(false);
    expect(involvesPublishing("in_review", "draft")).toBe(false);
    expect(involvesPublishing("draft", "published")).toBe(true);
    expect(involvesPublishing("in_review", "published")).toBe(true);
    expect(involvesPublishing("published", "draft")).toBe(true);
    expect(involvesPublishing("draft", "draft")).toBe(false);
  });
});
