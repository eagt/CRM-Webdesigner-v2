import { describe, expect, it } from "vitest";
import { SITE_STATUSES, siteStatusSchema, statusMoveAllowed } from "@/spec";

// The lifecycle of `meta.status` (P11.7, reworked in P11.1): draft and in
// review. Going live is `sites.published_version`, not a status.

describe("the status lifecycle", () => {
  it("lists the two states a spec can be moved between", () => {
    expect(SITE_STATUSES).toEqual(["draft", "in_review"]);
  });

  it("moves between draft and in review, both ways, and may stay put", () => {
    expect(statusMoveAllowed("draft", "in_review")).toBe(true);
    expect(statusMoveAllowed("in_review", "draft")).toBe(true);
    expect(statusMoveAllowed("draft", "draft")).toBe(true);
    expect(statusMoveAllowed("in_review", "in_review")).toBe(true);
  });

  it("never moves into published: that is the pointer now", () => {
    expect(statusMoveAllowed("draft", "published")).toBe(false);
    expect(statusMoveAllowed("in_review", "published")).toBe(false);
  });

  it("can still read a stored published status, and lets it leave", () => {
    expect(siteStatusSchema.parse("published")).toBe("published");
    expect(statusMoveAllowed("published", "published")).toBe(true);
    expect(statusMoveAllowed("published", "draft")).toBe(true);
    expect(statusMoveAllowed("published", "in_review")).toBe(true);
  });
});
