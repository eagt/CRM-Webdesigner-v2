import { describe, expect, it } from "vitest";
import { numberThreads } from "@/crm/review/numbering";
import type { CommentThread } from "@/crm/review/comments";

const t = (id: string, over: Partial<CommentThread> = {}): CommentThread => ({
  id,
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
  it("numbers the open threads with a point like the pins on the review page, then the rest", () => {
    const numbers = numberThreads([
      t("whole", { sectionId: null, point: null }),
      t("a"),
      t("done", { resolvedAt: "2026-12-19T11:00:00Z" }),
      t("b"),
    ]);
    expect(numbers.get("a")).toBe(1);
    expect(numbers.get("b")).toBe(2);
    expect(numbers.get("whole")).toBe(3);
    expect(numbers.has("done")).toBe(false);
  });
});
