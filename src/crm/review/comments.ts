import { z } from "zod";
import type { Role } from "../auth/membership";
import { mayViewCompany } from "../portal/companies";
import type { Viewer } from "../portal/viewer";
import { getVersion } from "../site-repository";
import {
  MAX_COMMENT_LENGTH,
  MAX_QUOTE_LENGTH,
  SITE_HEADER_ID,
} from "./comments-limits";

/**
 * Review comments (P6.2): the server half, as plain functions over a `Viewer`
 * (organisation and person come from the session, never the request). Every
 * function returns an outcome and never throws.
 *
 * Who may: whoever may see the company (`mayViewCompany`: an administrator, or
 * a team member or client assigned to it), which is the brief's "comment and
 * leave notes: yes" for all three roles. The database says the same in its
 * policies (`review_comments_*`, proven with real sign-ins in
 * `tests/integration/review-comments.test.ts`); these functions use the
 * server's key after identifying the person, like the rest of the app.
 *
 * What is checked here that the database cannot: the section exists in the
 * version the person was looking at (section ids live inside the spec's
 * JSON), and the page is the section's own page (taken from the spec, never
 * from the request).
 *
 * Nothing is ever deleted. A comment is resolved or reopened; that is the one
 * change it takes.
 */

export type CommentFailure = "invalid" | "not_found" | "failed";
export type AddOutcome =
  { ok: true; id: string } | { ok: false; code: CommentFailure };
export type ResolveOutcome = { ok: true } | { ok: false; code: CommentFailure };

export { MAX_COMMENT_LENGTH };

const uuid = z.uuid();
const bodySchema = z
  .string()
  .transform((text) => text.trim())
  .pipe(z.string().min(1).max(MAX_COMMENT_LENGTH));

/**
 * The words a reviewer underlined (X.25 Part B): whitespace collapsed, at most
 * 300 characters, never empty. The section they are read from is checked by
 * `addComment` (a quote needs one; the database says the same).
 */
const quoteSchema = z
  .string()
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1).max(MAX_QUOTE_LENGTH))
  .nullable()
  .optional();

const addSchema = z.strictObject({
  companyId: uuid,
  siteId: uuid,
  /** The version of the site the person was looking at. */
  version: z.number().int().min(1).max(1_000_000),
  sectionId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .nullable()
    .optional(),
  point: z
    .strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
    .nullable()
    .optional(),
  body: bodySchema,
  quote: quoteSchema,
});

const replySchema = z.strictObject({
  companyId: uuid,
  parentId: uuid,
  body: bodySchema,
});

const resolveSchema = z.strictObject({
  companyId: uuid,
  commentId: uuid,
  resolved: z.boolean(),
});

/** Coordinates are stored to four places (`numeric(5,4)`). */
const fourPlaces = (n: number) => Math.round(n * 10_000) / 10_000;

const FOREIGN_KEY_VIOLATION = "23503";

/** A new comment on a site, about a section (and a point on it) or the whole site. */
export async function addComment(
  viewer: Viewer,
  request: unknown,
): Promise<AddOutcome> {
  const parsed = addSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const { companyId, siteId, version, body } = parsed.data;
  const sectionId = parsed.data.sectionId ?? null;
  const point = parsed.data.point ?? null;
  const quote = parsed.data.quote ?? null;
  if (point && !sectionId) return { ok: false, code: "invalid" };
  if (quote && !sectionId) return { ok: false, code: "invalid" };
  try {
    if (!(await mayViewCompany(viewer, companyId))) {
      return { ok: false, code: "not_found" };
    }
    const site = await viewer.db
      .from("sites")
      .select("id")
      .eq("id", siteId)
      .eq("company_id", companyId)
      .eq("organisation_id", viewer.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (site.error) return { ok: false, code: "failed" };
    if (!site.data) return { ok: false, code: "not_found" };

    let pageSlug: string | null = null;
    // The header is on every page, so it is about no page in particular.
    if (sectionId && sectionId !== SITE_HEADER_ID) {
      const stored = await getVersion(viewer.db, {
        organisationId: viewer.organisationId,
        siteId,
        version,
      }).catch(() => null);
      if (!stored) return { ok: false, code: "not_found" };
      const page = stored.spec.pages.find((p) =>
        p.sections.some((s) => s.id === sectionId),
      );
      if (!page) return { ok: false, code: "invalid" };
      pageSlug = page.slug;
    }

    const { data, error } = await viewer.db
      .from("review_comments")
      .insert({
        organisation_id: viewer.organisationId,
        company_id: companyId,
        site_id: siteId,
        version,
        section_id: sectionId,
        page_slug: pageSlug,
        point_x: point ? fourPlaces(point.x) : null,
        point_y: point ? fourPlaces(point.y) : null,
        quote,
        author_id: viewer.userId,
        body,
      })
      .select("id")
      .single();
    if (error) {
      // The version does not exist.
      return {
        ok: false,
        code: error.code === FOREIGN_KEY_VIOLATION ? "not_found" : "failed",
      };
    }
    return { ok: true, id: data.id };
  } catch {
    return { ok: false, code: "failed" };
  }
}

/** A reply to a root comment, in its thread. */
export async function replyToComment(
  viewer: Viewer,
  request: unknown,
): Promise<AddOutcome> {
  const parsed = replySchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const { companyId, parentId, body } = parsed.data;
  try {
    if (!(await mayViewCompany(viewer, companyId))) {
      return { ok: false, code: "not_found" };
    }
    const parent = await viewer.db
      .from("review_comments")
      .select("id, site_id, version, parent_id")
      .eq("id", parentId)
      .eq("company_id", companyId)
      .eq("organisation_id", viewer.organisationId)
      .maybeSingle();
    if (parent.error) return { ok: false, code: "failed" };
    if (!parent.data) return { ok: false, code: "not_found" };
    // A thread is one level deep.
    if (parent.data.parent_id !== null) return { ok: false, code: "invalid" };
    const { data, error } = await viewer.db
      .from("review_comments")
      .insert({
        organisation_id: viewer.organisationId,
        company_id: companyId,
        site_id: parent.data.site_id,
        version: parent.data.version,
        parent_id: parent.data.id,
        author_id: viewer.userId,
        body,
      })
      .select("id")
      .single();
    if (error) return { ok: false, code: "failed" };
    return { ok: true, id: data.id };
  } catch {
    return { ok: false, code: "failed" };
  }
}

/** Resolve a root comment (its thread), or reopen it. Nothing is deleted. */
export async function setCommentResolved(
  viewer: Viewer,
  request: unknown,
): Promise<ResolveOutcome> {
  const parsed = resolveSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const { companyId, commentId, resolved } = parsed.data;
  try {
    if (!(await mayViewCompany(viewer, companyId))) {
      return { ok: false, code: "not_found" };
    }
    const { data, error } = await viewer.db
      .from("review_comments")
      .update(
        resolved
          ? {
              resolved_at: new Date().toISOString(),
              resolved_by: viewer.userId,
            }
          : { resolved_at: null, resolved_by: null },
      )
      .eq("id", commentId)
      .eq("company_id", companyId)
      .eq("organisation_id", viewer.organisationId)
      .is("parent_id", null)
      .select("id");
    if (error) return { ok: false, code: "failed" };
    if (!data?.length) return { ok: false, code: "not_found" };
    return { ok: true };
  } catch {
    return { ok: false, code: "failed" };
  }
}

export interface CommentView {
  id: string;
  authorId: string;
  /** What the author is in the organisation (no display names yet). */
  authorRole: Role | null;
  body: string;
  createdAt: string;
}

export interface CommentThread extends CommentView {
  /** Permanent site-wide number, retained when resolved. */
  pinNumber: number;
  version: number;
  sectionId: string | null;
  pageSlug: string | null;
  point: { x: number; y: number } | null;
  /** The words the reviewer underlined, or `null` (X.25 Part B). */
  quote: string | null;
  resolvedAt: string | null;
  resolvedByRole: Role | null;
  replies: CommentView[];
}

export type ThreadsOutcome =
  { ok: true; threads: CommentThread[] } | { ok: false; code: CommentFailure };

const isRole = (value: unknown): value is Role =>
  value === "admin" || value === "team" || value === "client";

/** The threads of a site, oldest first, each with its replies oldest first. */
export async function listCommentThreads(
  viewer: Viewer,
  input: { companyId: string; siteId: string },
): Promise<ThreadsOutcome> {
  if (!uuid.safeParse(input.companyId).success) {
    return { ok: false, code: "invalid" };
  }
  if (!uuid.safeParse(input.siteId).success) {
    return { ok: false, code: "invalid" };
  }
  try {
    if (!(await mayViewCompany(viewer, input.companyId))) {
      return { ok: false, code: "not_found" };
    }
    const rows = await viewer.db
      .from("review_comments")
      .select(
        "id, parent_id, pin_number, version, section_id, page_slug, point_x, point_y, quote, author_id, body, created_at, resolved_at, resolved_by",
      )
      .eq("site_id", input.siteId)
      .eq("company_id", input.companyId)
      .eq("organisation_id", viewer.organisationId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });
    if (rows.error) return { ok: false, code: "failed" };

    const people = new Set<string>();
    for (const row of rows.data) {
      people.add(row.author_id);
      if (row.resolved_by) people.add(row.resolved_by);
    }
    const roles = new Map<string, Role>();
    if (people.size > 0) {
      const found = await viewer.db
        .from("memberships")
        .select("user_id, role")
        .eq("organisation_id", viewer.organisationId)
        .in("user_id", [...people]);
      if (found.error) return { ok: false, code: "failed" };
      for (const m of found.data)
        if (isRole(m.role)) roles.set(m.user_id, m.role);
    }

    const threads = new Map<string, CommentThread>();
    for (const row of rows.data) {
      if (row.parent_id !== null) continue;
      if (row.pin_number === null) return { ok: false, code: "failed" };
      threads.set(row.id, {
        pinNumber: row.pin_number,
        id: row.id,
        authorId: row.author_id,
        authorRole: roles.get(row.author_id) ?? null,
        body: row.body,
        createdAt: row.created_at,
        version: row.version,
        sectionId: row.section_id,
        pageSlug: row.page_slug,
        point:
          row.point_x !== null && row.point_y !== null
            ? { x: Number(row.point_x), y: Number(row.point_y) }
            : null,
        quote: row.quote,
        resolvedAt: row.resolved_at,
        resolvedByRole: row.resolved_by
          ? (roles.get(row.resolved_by) ?? null)
          : null,
        replies: [],
      });
    }
    for (const row of rows.data) {
      if (row.parent_id === null) continue;
      threads.get(row.parent_id)?.replies.push({
        id: row.id,
        authorId: row.author_id,
        authorRole: roles.get(row.author_id) ?? null,
        body: row.body,
        createdAt: row.created_at,
      });
    }
    return { ok: true, threads: [...threads.values()] };
  } catch {
    return { ok: false, code: "failed" };
  }
}
