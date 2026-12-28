import { z } from "zod";
import { mayViewCompany } from "../portal/companies";
import type { Viewer } from "../portal/viewer";
import { saveVersionFor } from "../save-version";
import { getSite } from "../site-repository";
import {
  applyTextEdit,
  listEditableTexts,
  type EditableText,
} from "./editable";

/**
 * The team decides a client's pending text change (P11.6).
 *
 * - **Approve** writes the client's words into the site's NEWEST version
 *   through the normal save (`saveVersionFor`), with the team member as the
 *   author: the same rights (a section limit, the status lifecycle), the same
 *   version history, the same conflict check as any save. The change is then
 *   marked approved. A change read from an older version is applied to the
 *   live spec, so the team's own changes since are kept; the screen shows the
 *   words the client read next to the live words, and the team member decides.
 * - **Reject** needs a note for the client and changes nothing on the site.
 *
 * Only an administrator, or a team member assigned to the company, decides; a
 * client never does. A decision is final (the database trigger holds it). Like
 * the rest of this folder, the organisation and the person come from the
 * session, and outcomes never throw.
 */

export type DecideFailure =
  | "invalid"
  | "not_found"
  | "not_allowed"
  /** Already decided, or replaced by newer words. */
  | "not_pending"
  /** The text is no longer one a client can change (the site moved on). */
  | "not_editable"
  | "note_required"
  /** Someone saved a newer version first; open the queue again. */
  | "conflict"
  | "failed";

export type DecideOutcome =
  | {
      ok: true;
      id: string;
      status: "approved" | "rejected";
      /** The version written, or `null` when none was (a rejection, or words the site already had). */
      version: number | null;
    }
  | { ok: false; code: DecideFailure };

/** Longest note to the client; the database holds the same limit. */
export const MAX_DECISION_NOTE_LENGTH = 2000;

const ids = {
  companyId: z.uuid(),
  editId: z.uuid(),
};
const requestSchema = z.discriminatedUnion("decision", [
  z.strictObject({ ...ids, decision: z.literal("approve") }),
  z.strictObject({
    ...ids,
    decision: z.literal("reject"),
    note: z.string().max(MAX_DECISION_NOTE_LENGTH).optional(),
  }),
]);

const where = (text: EditableText): string =>
  `${text.pageTitle} › ${text.label}`.slice(0, 300);

export async function decideTextEdit(
  viewer: Viewer,
  request: unknown,
): Promise<DecideOutcome> {
  const parsed = requestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const input = parsed.data;
  try {
    if (!(await mayViewCompany(viewer, input.companyId))) {
      return { ok: false, code: "not_found" };
    }
    if (viewer.role === "client") return { ok: false, code: "not_allowed" };

    const found = await viewer.db
      .from("text_edits")
      .select("id, site_id, section_id, path, after_text, status")
      .eq("id", input.editId)
      .eq("company_id", input.companyId)
      .eq("organisation_id", viewer.organisationId)
      .maybeSingle();
    if (found.error) return { ok: false, code: "failed" };
    if (!found.data) return { ok: false, code: "not_found" };
    const edit = found.data;
    if (edit.status !== "pending") return { ok: false, code: "not_pending" };

    if (input.decision === "reject") {
      const note = (input.note ?? "").trim();
      if (note.length === 0) return { ok: false, code: "note_required" };
      return await mark(viewer, edit.id, "rejected", note, null);
    }

    const site = await getSite(viewer.db, {
      organisationId: viewer.organisationId,
      siteId: edit.site_id,
    });
    const live = site.current.spec;
    const target = listEditableTexts(live).find(
      (t) => t.sectionId === edit.section_id && t.path === edit.path,
    );
    if (!target) return { ok: false, code: "not_editable" };

    // The site already has these words (typed by the team, or a first attempt
    // that saved and then failed to mark the change): no new version.
    if (target.text === edit.after_text) {
      return await mark(viewer, edit.id, "approved", null, null);
    }

    let next;
    try {
      next = applyTextEdit(live, {
        sectionId: edit.section_id,
        path: edit.path,
        text: edit.after_text,
      });
    } catch {
      return { ok: false, code: "not_editable" };
    }
    const saved = await saveVersionFor(
      {
        db: viewer.db,
        organisationId: viewer.organisationId,
        companyId: input.companyId,
        authorId: viewer.userId,
      },
      {
        siteId: site.id,
        baseVersion: site.current.version,
        summary: `Client text change approved: ${where(target)}`,
        spec: next,
      },
    );
    if (!saved.ok) {
      return {
        ok: false,
        code:
          saved.reason === "conflict"
            ? "conflict"
            : saved.reason === "not-allowed"
              ? "not_allowed"
              : "failed",
      };
    }
    return await mark(viewer, edit.id, "approved", null, saved.version);
  } catch {
    return { ok: false, code: "failed" };
  }
}

/** Record the decision, once: only a change that is still pending is updated. */
async function mark(
  viewer: Viewer,
  id: string,
  status: "approved" | "rejected",
  note: string | null,
  version: number | null,
): Promise<DecideOutcome> {
  const updated = await viewer.db
    .from("text_edits")
    .update({
      status,
      decided_by: viewer.userId,
      decided_at: new Date().toISOString(),
      decision_note: note,
    })
    .eq("id", id)
    .eq("organisation_id", viewer.organisationId)
    .eq("status", "pending")
    .select("id");
  if (updated.error) return { ok: false, code: "failed" };
  if (updated.data.length !== 1) return { ok: false, code: "not_pending" };
  return { ok: true, id, status, version };
}
