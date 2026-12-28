import type { SupabaseClient } from "@supabase/supabase-js";
import { statusMoveAllowed, type SiteSpec } from "@/spec";
import type { Database } from "@/types/database.types";
import { getCompanyAccess, type Capability } from "./access";
import type { Role } from "./auth/membership";

/**
 * What a person may change in one save (P5.5), decided on the server from the
 * difference between the stored current version and the spec they send. The
 * editor hides what a person may not do (P5.7), but a hidden button is not a
 * wall: this is the wall, and it runs for every save and restore whatever
 * client sent it.
 *
 * Pure: the person's rights come in as data (`SaveRights`, read by
 * `loadSaveRights`), so the whole table of the brief is tested without a
 * database. The rules, from the brief's permissions table:
 *
 * | The save changes                                  | It needs                           |
 * | ------------------------------------------------- | ---------------------------------- |
 * | anything, by an administrator                     | nothing                            |
 * | anything, by a client                             | not possible (see below)           |
 * | anything, by a team member not on the company     | not possible                       |
 * | the content of a section                          | that section, if limited           |
 * | add a section or page, reorder sections or pages  | `add_reorder`                      |
 * | remove a section, page, media item, gallery, post, form, navigation link or block of a custom section | `delete` (and the section, if limited) |
 * | the design (`design.*`)                           | `design_tokens`                    |
 * | `meta.status` between draft and in review         | nothing more (any assigned team)   |
 * | `meta.status` to `published`, by anyone           | not possible (`status`)            |
 * | publish or unpublish (the pointer, not a save)    | `publish`: `publishDenialsFor`     |
 * | add or edit a media item                          | nothing more (it is content)       |
 * | everything site-wide (page titles and SEO, navigation, forms, galleries, blog, redirects, source, the other `meta`) | no section limit |
 *
 * "If limited": a team member with section grants on this site may change only
 * the listed sections; with none they may change every section.
 *
 * Clients: the brief lets a client edit text only, as an opt-in that goes to a
 * pending state for approval. That state is `text_edits` (P11.5, `text-edits/`):
 * a client's words wait there and change nothing. A client's save is still
 * refused outright; approving a change (P11.6) is what writes a version, by
 * the team member's own save. A client still views, comments and completes the
 * questionnaire. The database also refuses a client removing content (P5.4).
 *
 * `restore` is its own right: `canRestore`. Publishing is its own right too,
 * and is not a save: `publishDenialsFor` (P11.1; the gate is in `publish-site.ts`).
 */

export interface SaveRights {
  role: Role;
  /** Assigned to the site's company (admins need none). */
  assigned: boolean;
  capabilities: readonly Capability[];
  /** The sections this person is limited to on this site, or `null` for no limit. */
  sectionLimit: readonly string[] | null;
}

/** Why a change was refused. One per rule, so the editor can say which. */
export type Denial =
  | "client"
  | "unassigned"
  | "design"
  | "publish"
  /** The status move is not in the lifecycle (P11.7); refused to everyone. */
  | "status"
  /** The version to publish fails the pre-publish gate (P11.1); refused to everyone. */
  | "not_ready"
  | "add_reorder"
  | "delete"
  | "section"
  | "site_wide";

const REVISION_FIELDS = ["version", "updatedAt", "updatedBy"] as const;

/** A stable text for a JSON value: object keys sorted, so key order never counts as a change. */
function canonical(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

interface Located {
  pageId: string;
  json: string;
}

function sectionsOf(spec: SiteSpec): Map<string, Located> {
  const map = new Map<string, Located>();
  for (const page of spec.pages) {
    for (const section of page.sections) {
      map.set(section.id, { pageId: page.id, json: canonical(section) });
    }
  }
  return map;
}

/** The ids of `ids` that are also in `keep`, in order. */
const common = (ids: readonly string[], keep: ReadonlySet<string>) =>
  ids.filter((id) => keep.has(id));

const sameSequence = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** The whole spec as text, without the fields the repository stamps on every save. */
function wholeSpec(spec: SiteSpec): string {
  const meta: Record<string, unknown> = { ...spec.meta };
  for (const key of REVISION_FIELDS) delete meta[key];
  return canonical({ ...spec, meta });
}

/** Everything outside what has its own rule: compared as a whole, "site-wide". */
function siteWide(spec: SiteSpec): string {
  const meta: Record<string, unknown> = { ...spec.meta };
  for (const key of REVISION_FIELDS) delete meta[key];
  delete meta.status;
  return canonical({
    schemaVersion: spec.schemaVersion,
    meta,
    source: spec.source,
    pages: spec.pages.map((page) => {
      const details: Record<string, unknown> = { ...page };
      delete details.sections;
      return details;
    }),
    galleries: spec.galleries,
    blog: spec.blog,
    navigation: spec.navigation,
    forms: spec.forms,
    redirects: spec.redirects,
  });
}

/**
 * Everything a person without `delete` must not be able to drop, as 'kind:id';
 * navigation links, the items of each gallery (P8.2b) and the blocks of each
 * custom section (P8.3b: its top-level blocks, its columns and the blocks in
 * them, together) by count, since they have no id of their own.
 */
function keptItems(spec: SiteSpec): {
  ids: Set<string>;
  nav: [number, number];
  galleryItems: Map<string, number>;
  blocks: Map<string, number>;
} {
  const ids = new Set<string>();
  for (const p of spec.pages) ids.add(`page:${p.id}`);
  for (const m of spec.mediaLibrary) ids.add(`media:${m.id}`);
  for (const g of spec.galleries) ids.add(`gallery:${g.id}`);
  for (const b of spec.blog.posts) ids.add(`post:${b.id}`);
  for (const f of spec.forms) ids.add(`form:${f.id}`);
  return {
    ids,
    nav: [spec.navigation.header.length, spec.navigation.footer.length],
    galleryItems: new Map(spec.galleries.map((g) => [g.id, g.items.length])),
    blocks: new Map(
      spec.pages.flatMap((p) =>
        p.sections.flatMap((section) =>
          section.type === "custom"
            ? [[section.id, blockCount(section.content.blocks)] as const]
            : [],
        ),
      ),
    ),
  };
}

/** Every block of a custom section: each top-level block, column and block in a column. */
function blockCount(
  blocks: Extract<
    SiteSpec["pages"][number]["sections"][number],
    { type: "custom" }
  >["content"]["blocks"],
): number {
  return blocks.reduce(
    (sum, block) =>
      sum +
      1 +
      (block.kind === "columns"
        ? block.columns.reduce((n, column) => n + 1 + column.blocks.length, 0)
        : 0),
    0,
  );
}

/** What `rights` may not change in going from `before` to `after`. Empty when the save is allowed. */
export function denialsFor(
  rights: SaveRights,
  before: SiteSpec,
  after: SiteSpec,
): Denial[] {
  // The lifecycle holds for everyone, an administrator too (P11.7).
  if (!statusMoveAllowed(before.meta.status, after.meta.status)) {
    return ["status"];
  }
  if (rights.role === "admin") return [];
  const nothingChanged = wholeSpec(before) === wholeSpec(after);
  if (rights.role === "client") return nothingChanged ? [] : ["client"];
  if (!rights.assigned) return ["unassigned"];
  if (nothingChanged) return [];

  const has = (c: Capability) => rights.capabilities.includes(c);
  const limit = rights.sectionLimit;
  const inLimit = (id: string) => limit === null || limit.includes(id);
  const denied = new Set<Denial>();

  // Sections.
  const was = sectionsOf(before);
  const now = sectionsOf(after);
  for (const [id, located] of was) {
    const next = now.get(id);
    if (!next) {
      if (!has("delete")) denied.add("delete");
      if (!inLimit(id)) denied.add("section");
    } else if (next.json !== located.json && !inLimit(id)) {
      denied.add("section");
    }
  }
  for (const id of now.keys()) {
    if (!was.has(id) && !has("add_reorder")) denied.add("add_reorder");
  }
  // Reordering: a section on another page, or the order of the sections both
  // versions have on a page, or the order of the pages.
  for (const [id, located] of was) {
    const next = now.get(id);
    if (next && next.pageId !== located.pageId && !has("add_reorder")) {
      denied.add("add_reorder");
    }
  }
  const beforePages = before.pages.map((p) => p.id);
  const afterPages = after.pages.map((p) => p.id);
  const pagesBefore = new Set(beforePages);
  const pagesAfter = new Set(afterPages);
  if (
    !sameSequence(
      common(beforePages, pagesAfter),
      common(afterPages, pagesBefore),
    ) ||
    afterPages.some((id) => !pagesBefore.has(id))
  ) {
    if (!has("add_reorder")) denied.add("add_reorder");
  }
  for (const page of after.pages) {
    const old = before.pages.find((p) => p.id === page.id);
    if (!old) continue;
    const oldIds = old.sections.map((s) => s.id);
    const newIds = page.sections.map((s) => s.id);
    if (
      !sameSequence(
        common(oldIds, new Set(newIds)),
        common(newIds, new Set(oldIds)),
      ) &&
      !has("add_reorder")
    ) {
      denied.add("add_reorder");
    }
  }

  // Removing anything else.
  const kept = keptItems(before);
  const stays = keptItems(after);
  const removedItem = [...kept.ids].some((k) => !stays.ids.has(k));
  const removedLink = stays.nav[0] < kept.nav[0] || stays.nav[1] < kept.nav[1];
  const removedGalleryItem = [...kept.galleryItems].some(
    ([id, count]) => (stays.galleryItems.get(id) ?? count) < count,
  );
  // A custom section removed as a whole is a removed section (above).
  const removedBlock = [...kept.blocks].some(
    ([id, count]) => (stays.blocks.get(id) ?? count) < count,
  );
  if (
    (removedItem || removedLink || removedGalleryItem || removedBlock) &&
    !has("delete")
  )
    denied.add("delete");

  // The design.
  if (
    canonical(before.design) !== canonical(after.design) &&
    !has("design_tokens")
  ) {
    denied.add("design");
  }

  // Site-wide content needs an unlimited person (media items are content for all).
  if (siteWide(before) !== siteWide(after) && limit !== null) {
    denied.add("site_wide");
  }
  return [...denied];
}

/** May this person restore an old version? An administrator, or a team member on the company with the right. */
export function canRestore(rights: SaveRights): boolean {
  if (rights.role === "admin") return true;
  return (
    rights.role === "team" &&
    rights.assigned &&
    rights.capabilities.includes("restore")
  );
}

/**
 * What stops this person publishing or unpublishing (P11.1). Empty when they
 * may: an administrator, or a team member on the company with `publish`. A
 * section limit does not matter, publishing is the whole site.
 */
export function publishDenialsFor(rights: SaveRights): Denial[] {
  if (rights.role === "admin") return [];
  if (rights.role === "client") return ["client"];
  if (!rights.assigned) return ["unassigned"];
  return rights.capabilities.includes("publish") ? [] : ["publish"];
}

/** What `loadSaveRights` found. */
export type LoadedRights =
  | { kind: "ok"; companyId: string; rights: SaveRights }
  /** The site is not in this organisation (or not at all). */
  | { kind: "no-site" }
  /** The person is not a member of the organisation. */
  | { kind: "no-member" };

/**
 * The person's rights on a site: their role, whether they are on its company,
 * their capabilities there and their section limit on this site. Server code
 * with a `service_role` client; the organisation comes from the actor.
 */
export async function loadSaveRights(
  db: SupabaseClient<Database>,
  input: { organisationId: string; siteId: string; userId: string },
): Promise<LoadedRights> {
  const site = await db
    .from("sites")
    .select("company_id, companies!inner(archived_at)")
    .is("archived_at", null)
    .is("companies.archived_at", null)
    .eq("id", input.siteId)
    .eq("organisation_id", input.organisationId)
    .maybeSingle();
  if (site.error) throw new Error(`site read failed: ${site.error.code}`);
  if (!site.data) return { kind: "no-site" };
  const access = await getCompanyAccess(db, {
    organisationId: input.organisationId,
    companyId: site.data.company_id,
    userId: input.userId,
  });
  if (!access) return { kind: "no-member" };
  return {
    kind: "ok",
    companyId: site.data.company_id,
    rights: {
      role: access.role,
      assigned: access.assigned,
      capabilities: access.capabilities,
      sectionLimit: access.sectionGrants[input.siteId] ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// What the editor shows (P5.7)
// ---------------------------------------------------------------------------

/**
 * What the editor lets a person try, derived from the SAME rights the server
 * checks a save against (`SaveRights`), so the screen and the wall cannot
 * drift apart: `tests/crm/save-permission.test.ts` asks `denialsFor` about a
 * change of each kind for every combination of rights and requires the flag
 * here to agree. Hiding or disabling a control is a courtesy (the person
 * learns before saving); the server's check is what holds.
 */
export interface EditorRights {
  /** Why nothing at all may be changed, or `null`. */
  readOnly: "client" | "unassigned" | null;
  /** The design (colours, fonts, spacing). */
  design: boolean;
  /** Add sections, reorder sections and pages. */
  addReorder: boolean;
  /** Remove navigation links (the editor has no other removal yet). */
  delete: boolean;
  /** Restore an earlier version. */
  restore: boolean;
  /** Publish and unpublish the site (P11.1). */
  publish: boolean;
  /** Page titles and search, navigation, and other content that belongs to no one section. */
  siteWide: boolean;
  /** The sections that may be changed, or `null` for every section. */
  sections: readonly string[] | null;
}

/** An administrator, and a host with no session (the fixed example): everything is open. */
export const FULL_RIGHTS: EditorRights = {
  readOnly: null,
  design: true,
  addReorder: true,
  delete: true,
  restore: true,
  publish: true,
  siteWide: true,
  sections: null,
};

export function editorRights(rights: SaveRights): EditorRights {
  if (rights.role === "admin") return FULL_RIGHTS;
  const closed = {
    design: false,
    addReorder: false,
    delete: false,
    restore: false,
    publish: false,
    siteWide: false,
    sections: [] as readonly string[],
  };
  if (rights.role === "client") return { ...closed, readOnly: "client" };
  if (!rights.assigned) return { ...closed, readOnly: "unassigned" };
  const has = (c: Capability) => rights.capabilities.includes(c);
  return {
    readOnly: null,
    design: has("design_tokens"),
    addReorder: has("add_reorder"),
    delete: has("delete"),
    restore: has("restore"),
    publish: has("publish"),
    siteWide: rights.sectionLimit === null,
    sections: rights.sectionLimit,
  };
}

/** May this section's content be changed? */
export function mayEditSection(
  rights: EditorRights,
  sectionId: string,
): boolean {
  if (rights.readOnly) return false;
  return rights.sections === null || rights.sections.includes(sectionId);
}
