"use client";

import type { SiteSpec } from "@/spec";
import type { CommentThread } from "./comments";
import type { ReviewActions } from "./CommentsPanel";
import { SiteReview } from "./SiteReview";

const COMPANY = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";
export const PREVIEW_VIEWER = "33333333-3333-4333-8333-333333333333";

/**
 * The review screen with fixed data, for the screenshot tests
 * (`/dev/portal/review`): the actions are fakes, so no server, session or
 * database is touched. `failing` makes every send fail, to show the refusal.
 */
export function ReviewPreview({
  spec,
  sectionCss,
  failing,
}: {
  spec: SiteSpec;
  sectionCss: readonly string[];
  failing: boolean;
}) {
  const hero = spec.pages[0].sections[0].id;
  const second = spec.pages[0].sections[1].id;
  const threads: CommentThread[] = [
    {
      id: "c1",
      pinNumber: 1,
      authorId: "44444444-4444-4444-8444-444444444444",
      authorRole: "client",
      body: "The heading is too small on my phone.",
      createdAt: "2026-11-29T10:00:00Z",
      version: 3,
      sectionId: hero,
      pageSlug: "",
      point: { x: 0.3, y: 0.5 },
      quote: null,
      resolvedAt: null,
      resolvedByRole: null,
      replies: [
        {
          id: "r1",
          authorId: PREVIEW_VIEWER,
          authorRole: "team",
          body: "Made it bigger, please look again.",
          createdAt: "2026-11-29T11:30:00Z",
        },
      ],
    },
    {
      id: "c2",
      pinNumber: 2,
      authorId: PREVIEW_VIEWER,
      authorRole: "team",
      body: "Which photo should go here?",
      createdAt: "2026-11-29T12:00:00Z",
      version: 2,
      sectionId: second,
      pageSlug: "",
      point: null,
      quote: null,
      resolvedAt: null,
      resolvedByRole: null,
      replies: [],
    },
    {
      id: "c3",
      pinNumber: 3,
      authorId: "44444444-4444-4444-8444-444444444444",
      authorRole: "client",
      body: "Love the colours overall.",
      createdAt: "2026-11-28T09:00:00Z",
      version: 3,
      sectionId: null,
      pageSlug: null,
      point: null,
      quote: null,
      resolvedAt: "2026-11-28T10:00:00Z",
      resolvedByRole: "admin",
      replies: [],
    },
  ];
  const sent = async () =>
    failing
      ? ({ ok: false, code: "failed" } as const)
      : ({ ok: true, id: "new" } as const);
  const actions: ReviewActions = {
    add: sent,
    reply: sent,
    resolve: async () =>
      failing ? ({ ok: false, code: "failed" } as const) : { ok: true },
  };
  return (
    <SiteReview
      companyId={COMPANY}
      siteId={SITE}
      spec={spec}
      slug=""
      pages={spec.pages.map((p) => ({
        slug: p.slug,
        title: p.title,
        href: `/dev/portal/review?page=${p.slug}`,
      }))}
      sectionCss={sectionCss}
      shownVersion={3}
      threads={threads}
      viewerId={PREVIEW_VIEWER}
      actions={actions}
    />
  );
}
