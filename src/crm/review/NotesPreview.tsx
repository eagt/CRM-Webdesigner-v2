"use client";

import { NotesPanel } from "./NotesPanel";

/** The notes with fixed data and a fake action, for `/dev/portal/notes` (screenshots). */
export function NotesPreview({ failing }: { failing: boolean }) {
  const me = "33333333-3333-4333-8333-333333333333";
  return (
    <NotesPanel
      projectId="11111111-1111-4111-8111-111111111111"
      viewerId={me}
      add={async () =>
        failing ? { ok: false, code: "failed" } : { ok: true, id: "new" }
      }
      notes={[
        {
          id: "n2",
          authorId: me,
          authorRole: "team",
          body: "Photos are booked for Thursday.",
          createdAt: "2026-11-29T12:00:00Z",
        },
        {
          id: "n1",
          authorId: "44444444-4444-4444-8444-444444444444",
          authorRole: "client",
          body: "We are closed on Mondays and on bank holidays, please say so on the contact page.",
          createdAt: "2026-11-28T09:30:00Z",
        },
      ]}
    />
  );
}
