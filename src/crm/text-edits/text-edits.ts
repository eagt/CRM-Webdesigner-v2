import { z } from "zod";
import { mayViewCompany } from "../portal/companies";
import type { Viewer } from "../portal/viewer";
import { getSite } from "../site-repository";
import { checkTextEdit } from "./editable";

/**
 * A client's text edits (P11.5). The company opts in (an administrator
 * switches it); then a client of the company can send new words for a text of
 * a visible section. The words wait as a pending change in `text_edits`: they
 * change nothing on the site until a team member approves them (P11.6).
 *
 * Same rules as comments and notes: the organisation and the author come from
 * the session, every function starts with `mayViewCompany`, outcomes never
 * throw, and the database holds the rest (opt-in, immutability, no delete).
 * The words a change replaces are read here from the newest version, never
 * taken from the request.
 */

export type TextEditFailure =
  | "invalid"
  | "not_found"
  | "not_allowed"
  | "not_enabled"
  | "not_editable"
  | "invalid_text"
  | "empty"
  | "too_long"
  | "unchanged"
  | "failed";

export type SubmitOutcome =
  { ok: true; id: string } | { ok: false; code: TextEditFailure };

const submitSchema = z.strictObject({
  companyId: z.uuid(),
  siteId: z.uuid(),
  sectionId: z.string().min(1).max(64),
  path: z.string().min(1).max(200),
  text: z.string().max(100_000),
});

/** A client sends new words for one text of the site's newest version. */
export async function submitTextEdit(
  viewer: Viewer,
  request: unknown,
): Promise<SubmitOutcome> {
  const parsed = submitSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const input = parsed.data;
  try {
    if (!(await mayViewCompany(viewer, input.companyId))) {
      return { ok: false, code: "not_found" };
    }
    if (viewer.role !== "client") return { ok: false, code: "not_allowed" };

    const company = await viewer.db
      .from("companies")
      .select("client_text_edits")
      .eq("id", input.companyId)
      .eq("organisation_id", viewer.organisationId)
      .maybeSingle();
    if (company.error || !company.data) return { ok: false, code: "failed" };
    if (!company.data.client_text_edits) {
      return { ok: false, code: "not_enabled" };
    }

    const site = await getSite(viewer.db, {
      organisationId: viewer.organisationId,
      siteId: input.siteId,
    }).catch(() => null);
    if (!site || site.companyId !== input.companyId) {
      return { ok: false, code: "not_found" };
    }

    const checked = checkTextEdit(site.current.spec, {
      sectionId: input.sectionId,
      path: input.path,
      text: input.text,
    });
    if (!checked.ok) return { ok: false, code: checked.code };

    const inserted = await viewer.db
      .from("text_edits")
      .insert({
        organisation_id: viewer.organisationId,
        company_id: input.companyId,
        site_id: site.id,
        base_version: site.current.version,
        section_id: input.sectionId,
        path: input.path,
        before_text: checked.before,
        after_text: checked.after,
        author_id: viewer.userId,
      })
      .select("id")
      .single();
    if (inserted.error) return { ok: false, code: "failed" };

    // The newest words for a text replace an earlier pending change to it. Not
    // one transaction with the insert: a failure here leaves two pending
    // changes for the text, which the team sees and decides; nothing is lost.
    await viewer.db
      .from("text_edits")
      .update({ status: "superseded" })
      .eq("site_id", site.id)
      .eq("section_id", input.sectionId)
      .eq("path", input.path)
      .eq("status", "pending")
      .neq("id", inserted.data.id);

    return { ok: true, id: inserted.data.id };
  } catch {
    return { ok: false, code: "failed" };
  }
}

const switchSchema = z.strictObject({
  companyId: z.uuid(),
  enabled: z.boolean(),
});

export type SwitchOutcome = { ok: true } | { ok: false; code: TextEditFailure };

/** The administrator turns client text edits on or off for a company. */
export async function setClientTextEdits(
  viewer: Viewer,
  request: unknown,
): Promise<SwitchOutcome> {
  const parsed = switchSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  try {
    if (!(await mayViewCompany(viewer, parsed.data.companyId))) {
      return { ok: false, code: "not_found" };
    }
    if (viewer.role !== "admin") return { ok: false, code: "not_allowed" };
    const updated = await viewer.db
      .from("companies")
      .update({ client_text_edits: parsed.data.enabled })
      .eq("id", parsed.data.companyId)
      .eq("organisation_id", viewer.organisationId)
      .select("id");
    if (updated.error) return { ok: false, code: "failed" };
    return updated.data.length === 1
      ? { ok: true }
      : { ok: false, code: "not_found" };
  } catch {
    return { ok: false, code: "failed" };
  }
}

export type TextEditStatus = "pending" | "approved" | "rejected" | "superseded";

export interface TextEdit {
  id: string;
  companyId: string;
  siteId: string;
  baseVersion: number;
  sectionId: string;
  path: string;
  before: string;
  after: string;
  authorId: string;
  status: TextEditStatus;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export type ListOutcome =
  { ok: true; edits: TextEdit[] } | { ok: false; code: TextEditFailure };

/** Most changes the screen reads. */
export const TEXT_EDITS_LIMIT = 200;

const listSchema = z.strictObject({
  companyId: z.uuid(),
  siteId: z.uuid().optional(),
  status: z.enum(["pending", "approved", "rejected", "superseded"]).optional(),
});

/** The company's text changes, newest first. */
export async function listTextEdits(
  viewer: Viewer,
  request: unknown,
): Promise<ListOutcome> {
  const parsed = listSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const input = parsed.data;
  try {
    if (!(await mayViewCompany(viewer, input.companyId))) {
      return { ok: false, code: "not_found" };
    }
    let query = viewer.db
      .from("text_edits")
      .select(
        "id, company_id, site_id, base_version, section_id, path, before_text, after_text, author_id, status, created_at, decided_by, decided_at, decision_note",
      )
      .eq("company_id", input.companyId)
      .eq("organisation_id", viewer.organisationId);
    if (input.siteId) query = query.eq("site_id", input.siteId);
    if (input.status) query = query.eq("status", input.status);
    const rows = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(TEXT_EDITS_LIMIT);
    if (rows.error) return { ok: false, code: "failed" };
    return {
      ok: true,
      edits: rows.data.map((r) => ({
        id: r.id,
        companyId: r.company_id,
        siteId: r.site_id,
        baseVersion: r.base_version,
        sectionId: r.section_id,
        path: r.path,
        before: r.before_text,
        after: r.after_text,
        authorId: r.author_id,
        status: r.status as TextEditStatus,
        createdAt: r.created_at,
        decidedBy: r.decided_by,
        decidedAt: r.decided_at,
        decisionNote: r.decision_note,
      })),
    };
  } catch {
    return { ok: false, code: "failed" };
  }
}
