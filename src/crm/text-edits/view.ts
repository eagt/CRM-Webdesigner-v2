import { z } from "zod";
import { listSites } from "../archive";
import { mayViewCompany } from "../portal/companies";
import type { Viewer } from "../portal/viewer";
import { getSite } from "../site-repository";
import { listEditableTexts } from "./editable";
import type { PanelText } from "./TextEditsPanel";
import { listTextEdits, type TextEdit } from "./text-edits";

/**
 * What the text-edit screen shows (P11.5), read for one person. A client of a
 * company that has opted in gets the texts they may change (the boxes); the
 * administrator and the team get the changes only (deciding them is P11.6).
 */

export type TextEditsView =
  | {
      ok: true;
      company: { id: string; name: string };
      /** The company has opted in to client text edits. */
      enabled: boolean;
      /** The site shown (the company's oldest, or the one asked for), or none yet. */
      site: { id: string; name: string } | null;
      /** For a client of an opted-in company: the texts they may change. */
      texts: PanelText[];
      /** The changes sent for the site, newest first, each described by page and text. */
      edits: (TextEdit & { where: string })[];
    }
  | { ok: false; code: "not_found" | "failed" };

const requestSchema = z.strictObject({
  companyId: z.uuid(),
  siteId: z.uuid().optional(),
});

async function readFlag(
  viewer: Viewer,
  companyId: string,
): Promise<{ name: string; enabled: boolean } | null> {
  const row = await viewer.db
    .from("companies")
    .select("name, client_text_edits")
    .eq("id", companyId)
    .eq("organisation_id", viewer.organisationId)
    .maybeSingle();
  if (row.error || !row.data) return null;
  return { name: row.data.name, enabled: row.data.client_text_edits };
}

export async function loadTextEditsView(
  viewer: Viewer,
  request: unknown,
): Promise<TextEditsView> {
  const parsed = requestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "not_found" };
  const { companyId } = parsed.data;
  try {
    if (!(await mayViewCompany(viewer, companyId))) {
      return { ok: false, code: "not_found" };
    }
    const company = await readFlag(viewer, companyId);
    if (!company) return { ok: false, code: "not_found" };
    const base = {
      ok: true as const,
      company: { id: companyId, name: company.name },
      enabled: company.enabled,
    };

    const sites = await listSites(viewer.db, {
      organisationId: viewer.organisationId,
      companyId,
    });
    const chosen =
      sites.find((s) => s.id === parsed.data.siteId) ?? sites[0] ?? null;
    if (!chosen) return { ...base, site: null, texts: [], edits: [] };

    const site = await getSite(viewer.db, {
      organisationId: viewer.organisationId,
      siteId: chosen.id,
    });
    const changes = await listTextEdits(viewer, {
      companyId,
      siteId: site.id,
    });
    if (!changes.ok) return { ok: false, code: "failed" };

    const all = listEditableTexts(site.current.spec);
    const where = (sectionId: string, path: string): string => {
      const text = all.find(
        (t) => t.sectionId === sectionId && t.path === path,
      );
      return text
        ? `${text.pageTitle} › ${text.label}`
        : `${sectionId} › ${path}`;
    };
    // Newest first, so the first pending change of a text is its latest.
    const waiting = new Map<string, string>();
    for (const edit of changes.edits) {
      const key = `${edit.sectionId}:${edit.path}`;
      if (edit.status === "pending" && !waiting.has(key)) {
        waiting.set(key, edit.after);
      }
    }
    const boxes =
      viewer.role === "client" && company.enabled
        ? all.map((t) => ({
            ...t,
            pending: waiting.get(`${t.sectionId}:${t.path}`) ?? null,
          }))
        : [];
    return {
      ...base,
      site: { id: site.id, name: site.current.spec.meta.name },
      texts: boxes,
      edits: changes.edits.map((e) => ({
        ...e,
        where: where(e.sectionId, e.path),
      })),
    };
  } catch {
    return { ok: false, code: "failed" };
  }
}

/**
 * Whether the company header shows the link to the text-edit screen: always
 * for the administrator and the team (who read the changes and switch the
 * setting), and for a client only once the company has opted in.
 */
export async function textEditsOpen(
  viewer: Viewer,
  companyId: string,
): Promise<boolean> {
  try {
    if (!(await mayViewCompany(viewer, companyId))) return false;
    if (viewer.role !== "client") return true;
    return (await readFlag(viewer, companyId))?.enabled === true;
  } catch {
    return false;
  }
}
