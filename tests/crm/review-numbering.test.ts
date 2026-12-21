import { describe, expect, it } from "vitest";
import { numberThreads } from "@/crm/review/numbering";
import type { CommentThread } from "@/crm/review/comments";

const t = (id: string, over: Partial<CommentThread> = {}): CommentThread => ({
  id,
  pinNumber: 1,
  authorId: "a",
  authorRole: "client",
  body: "b",
  createdAt: "2026-12-19T10:00:00Z",
  version: 1,
  sectionId: "s",
  pageSlug: "",
  point: { x: 0.1, y: 0.1 },
  quote: null,
  resolvedAt: null,
  resolvedByRole: null,
  replies: [],
  ...over,
});

describe("numberThreads", () => {
  it("keeps stored numbers across resolved comments, versions and whole-site comments", () => {
    const numbers = numberThreads([
      t("first", {
        pinNumber: 1,
        version: 1,
        resolvedAt: "2026-12-19T11:00:00Z",
      }),
      t("whole", { pinNumber: 2, sectionId: null, point: null }),
      t("later", { pinNumber: 3, version: 2 }),
    ]);
    expect(numbers.get("first")).toBe(1);
    expect(numbers.get("whole")).toBe(2);
    expect(numbers.get("later")).toBe(3);
  });
});
