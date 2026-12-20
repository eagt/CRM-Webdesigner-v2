import { z } from "zod";
import type { Role } from "../auth/membership";
import { mayViewCompany } from "../portal/companies";
import type { Viewer } from "../portal/viewer";

/**
 * The company's activity feed (P6.6): what happened on a company, newest
 * first, for everyone who may see it. Nothing is stored for the feed: it is
 * read from the rows the other screens already write (comments, notes, review
 * steps, saved versions), so it can never disagree with them and needs no
 * migration. Same rules as the other review reads: `mayViewCompany` first,
 * the organisation comes from the session, outcomes never throw.
 */

export type FeedKind =
  | "comment"
  | "reply"
  | "resolved"
  | "note"
  | "review_requested"
  | "approved"
  | "changes_requested"
  | "version";

export interface FeedItem {
  /** Unique across kinds (the kind and the row id). */
  key: string;
  kind: FeedKind;
  actorId: string;
  actorRole: Role | null;
  /** The text to show: a comment, note or summary. May be empty. */
  text: string;
  /** The site version the item is about, when it has one. */
  version: number | null;
  createdAt: string;
}

export type FeedFailure = "invalid" | "not_found" | "failed";
export type FeedOutcome =
  { ok: true; items: FeedItem[] } | { ok: false; code: FeedFailure };

/** Most items the feed shows. Each source is read to the same limit first. */
export const FEED_LIMIT = 50;

const isRole = (r: string): r is Role =>
  r === "admin" || r === "team" || r === "client";

/** The newest activity on a company, newest first. */
export async function listFeed(
  viewer: Viewer,
  input: { companyId: string },
): Promise<FeedOutcome> {
  if (!z.uuid().safeParse(input.companyId).success) {
    return { ok: false, code: "invalid" };
  }
  try {
    if (!(await mayViewCompany(viewer, input.companyId))) {
      return { ok: false, code: "not_found" };
    }
    const scope = {
      company: input.companyId,
      organisation: viewer.organisationId,
    };
    const sites = await viewer.db
      .from("sites")
      .select("id")
      .eq("company_id", scope.company)
      .eq("organisation_id", scope.organisation);
    if (sites.error) return { ok: false, code: "failed" };
    const siteIds = sites.data.map((s) => s.id);

    const [comments, notes, steps, versions] = await Promise.all([
      viewer.db
        .from("review_comments")
        .select(
          "id, author_id, body, parent_id, version, created_at, resolved_at, resolved_by",
        )
        .eq("company_id", scope.company)
        .eq("organisation_id", scope.organisation)
        .order("created_at", { ascending: false })
        .limit(FEED_LIMIT),
      viewer.db
        .from("company_notes")
        .select("id, author_id, body, created_at")
        .eq("company_id", scope.company)
        .eq("organisation_id", scope.organisation)
        .order("created_at", { ascending: false })
        .limit(FEED_LIMIT),
      viewer.db
        .from("review_events")
        .select("id, actor_id, kind, note, version, created_at")
        .eq("company_id", scope.company)
        .eq("organisation_id", scope.organisation)
        .order("seq", { ascending: false })
        .limit(FEED_LIMIT),
      siteIds.length === 0
        ? Promise.resolve({ data: [], error: null })
        : viewer.db
            .from("site_versions")
            .select("id, author_id, version, change_summary, created_at")
            .in("site_id", siteIds)
            .eq("organisation_id", scope.organisation)
            .order("created_at", { ascending: false })
            .limit(FEED_LIMIT),
    ]);
    if (comments.error || notes.error || steps.error || versions.error) {
      return { ok: false, code: "failed" };
    }

    const items: Omit<FeedItem, "actorRole">[] = [];
    for (const c of comments.data) {
      items.push({
        key: `comment:${c.id}`,
        kind: c.parent_id ? "reply" : "comment",
        actorId: c.author_id,
        text: c.body,
        version: c.version,
        createdAt: c.created_at,
      });
      if (c.resolved_at && c.resolved_by) {
        items.push({
          key: `resolved:${c.id}`,
          kind: "resolved",
          actorId: c.resolved_by,
          text: c.body,
          version: c.version,
          createdAt: c.resolved_at,
        });
      }
    }
    for (const n of notes.data) {
      items.push({
        key: `note:${n.id}`,
        kind: "note",
        actorId: n.author_id,
        text: n.body,
        version: null,
        createdAt: n.created_at,
      });
    }
    for (const s of steps.data) {
      const kind =
        s.kind === "requested"
          ? "review_requested"
          : s.kind === "approved" || s.kind === "changes_requested"
            ? s.kind
            : null;
      if (!kind) continue;
      items.push({
        key: `review:${s.id}`,
        kind,
        actorId: s.actor_id,
        text: s.note ?? "",
        version: s.version,
        createdAt: s.created_at,
      });
    }
    for (const v of versions.data) {
      items.push({
        key: `version:${v.id}`,
        kind: "version",
        actorId: v.author_id,
        text: v.change_summary,
        version: v.version,
        createdAt: v.created_at,
      });
    }

    items.sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || b.key.localeCompare(a.key),
    );
    const shown = items.slice(0, FEED_LIMIT);

    const people = [...new Set(shown.map((i) => i.actorId))];
    const roles = new Map<string, Role>();
    if (people.length > 0) {
      const found = await viewer.db
        .from("memberships")
        .select("user_id, role")
        .eq("organisation_id", scope.organisation)
        .in("user_id", people);
      if (found.error) return { ok: false, code: "failed" };
      for (const m of found.data) {
        if (isRole(m.role)) roles.set(m.user_id, m.role);
      }
    }
    return {
      ok: true,
      items: shown.map((i) => ({
        ...i,
        actorRole: roles.get(i.actorId) ?? null,
      })),
    };
  } catch {
    return { ok: false, code: "failed" };
  }
}
