import { z } from "zod";
import type { Role } from "../auth/membership";
import { mayViewCompany } from "../portal/companies";
import type { Viewer } from "../portal/viewer";
import { MAX_COMMENT_LENGTH } from "./comments-limits";

/**
 * Company notes (P6.3): short messages about the company as a whole, shared by
 * everyone who may see it (administrator, assigned team members, assigned
 * clients). Same rules as comments: the organisation and author come from the
 * session, every function starts with `mayViewCompany`, outcomes never throw,
 * and a note is never edited or deleted (the database refuses it).
 */

export type NoteFailure = "invalid" | "not_found" | "failed";
export type AddNoteOutcome =
  { ok: true; id: string } | { ok: false; code: NoteFailure };

const addSchema = z.strictObject({
  companyId: z.uuid(),
  body: z
    .string()
    .transform((text) => text.trim())
    .pipe(z.string().min(1).max(MAX_COMMENT_LENGTH)),
});

export async function addNote(
  viewer: Viewer,
  request: unknown,
): Promise<AddNoteOutcome> {
  const parsed = addSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  try {
    if (!(await mayViewCompany(viewer, parsed.data.companyId))) {
      return { ok: false, code: "not_found" };
    }
    const { data, error } = await viewer.db
      .from("company_notes")
      .insert({
        organisation_id: viewer.organisationId,
        company_id: parsed.data.companyId,
        author_id: viewer.userId,
        body: parsed.data.body,
      })
      .select("id")
      .single();
    if (error) return { ok: false, code: "failed" };
    return { ok: true, id: data.id };
  } catch {
    return { ok: false, code: "failed" };
  }
}

export interface CompanyNote {
  id: string;
  authorId: string;
  authorRole: Role | null;
  body: string;
  createdAt: string;
}

export type NotesOutcome =
  { ok: true; notes: CompanyNote[] } | { ok: false; code: NoteFailure };

/** Most notes the screen reads. */
export const NOTES_LIMIT = 200;

/** The company's notes, newest first. */
export async function listNotes(
  viewer: Viewer,
  input: { companyId: string },
): Promise<NotesOutcome> {
  if (!z.uuid().safeParse(input.companyId).success) {
    return { ok: false, code: "invalid" };
  }
  try {
    if (!(await mayViewCompany(viewer, input.companyId))) {
      return { ok: false, code: "not_found" };
    }
    const rows = await viewer.db
      .from("company_notes")
      .select("id, author_id, body, created_at")
      .eq("company_id", input.companyId)
      .eq("organisation_id", viewer.organisationId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(NOTES_LIMIT);
    if (rows.error) return { ok: false, code: "failed" };
    const people = [...new Set(rows.data.map((r) => r.author_id))];
    const roles = new Map<string, Role>();
    if (people.length > 0) {
      const found = await viewer.db
        .from("memberships")
        .select("user_id, role")
        .eq("organisation_id", viewer.organisationId)
        .in("user_id", people);
      if (found.error) return { ok: false, code: "failed" };
      for (const m of found.data) {
        if (m.role === "admin" || m.role === "team" || m.role === "client") {
          roles.set(m.user_id, m.role);
        }
      }
    }
    return {
      ok: true,
      notes: rows.data.map((r) => ({
        id: r.id,
        authorId: r.author_id,
        authorRole: roles.get(r.author_id) ?? null,
        body: r.body,
        createdAt: r.created_at,
      })),
    };
  } catch {
    return { ok: false, code: "failed" };
  }
}
