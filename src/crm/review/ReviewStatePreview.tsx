"use client";

import { ReviewStatusPanel } from "./ReviewStatusPanel";
import type { ReviewState } from "./review-state";

const me = "33333333-3333-4333-8333-333333333333";
const client = "44444444-4444-4444-8444-444444444444";

/** The review panel with fixed data and fake actions, for `/dev/portal/review-<state>` (screenshots). */
export function ReviewStatePreview({
  state,
  canRequest,
  failing,
}: {
  state: ReviewState;
  canRequest: boolean;
  failing: boolean;
}) {
  const steps = [
    state === "approved"
      ? {
          id: "s3",
          version: 3,
          kind: "approved" as const,
          actorId: client,
          actorRole: "client" as const,
          note: null,
          createdAt: "2026-11-29T15:00:00Z",
        }
      : null,
    state === "changes_requested"
      ? {
          id: "s3",
          version: 3,
          kind: "changes_requested" as const,
          actorId: client,
          actorRole: "client" as const,
          note: "The logo is too small on the home page.",
          createdAt: "2026-11-29T15:00:00Z",
        }
      : null,
    state !== "none"
      ? {
          id: "s2",
          version: 3,
          kind: "requested" as const,
          actorId: me,
          actorRole: "team" as const,
          note: "Please look at the new opening hours.",
          createdAt: "2026-11-29T12:00:00Z",
        }
      : null,
  ].filter((s) => s !== null);
  const act = async () =>
    failing
      ? ({ ok: false, code: "stale" } as const)
      : ({ ok: true, id: "n" } as const);
  return (
    <ReviewStatusPanel
      projectId="11111111-1111-4111-8111-111111111111"
      siteId="22222222-2222-4222-8222-222222222222"
      status={{ state, latestVersion: 3, steps }}
      shownVersion={3}
      canRequest={canRequest}
      viewerId={me}
      actions={{ request: act, decide: act }}
    />
  );
}
