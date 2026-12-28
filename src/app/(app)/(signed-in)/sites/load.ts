import { notFound } from "next/navigation";
import { resolveGenerationActor } from "@/crm/generation/actor";
import { uploadLimitBytes } from "@/crm/media/limits";
import { orgStorageUsage } from "@/crm/media/uploads";
import { getOrganisationSettings } from "@/crm/organisation-settings-repository";
import {
  editorRights,
  loadSaveRights,
  type EditorRights,
} from "@/crm/save-permission";
import { getQuestionnaireAnswers } from "@/crm/questionnaire-repository";
import { getSite } from "@/crm/site-repository";
import { resolveViewer } from "@/crm/portal/viewer";
import { mayViewCompany } from "@/crm/portal/companies";
import { listCommentThreads } from "@/crm/review/comments";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What the signed-in site screens read (P4.1, P4.7, P4.11; real addresses since
 * P5.1). Everything is read for the SIGNED-IN PERSON's own organisation (the
 * actor, `src/crm/generation/actor.ts`), so a site id from another
 * organisation, or one that does not exist, is a 404 and shows nothing. The
 * proxy and `SignedInShell` already keep out anyone who is not signed in; a
 * missing actor here is a 404 as the last line.
 */
async function actorOrNotFound() {
  const actor = await resolveGenerationActor();
  if (!actor) notFound();
  return actor;
}

/** The current spec and version of a stored site, for the editor. */
export async function loadStoredSite(siteId: string) {
  const actor = await actorOrNotFound();
  if (!UUID.test(siteId)) notFound();
  try {
    const site = await getSite(actor.db, {
      organisationId: actor.organisationId,
      siteId,
    });
    const viewer = await resolveViewer();
    const live = await actor.db
      .from("sites")
      .select("id")
      .eq("id", siteId)
      .eq("organisation_id", actor.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (
      !viewer ||
      !live.data ||
      !(await mayViewCompany(viewer, site.companyId))
    )
      notFound();
    return {
      spec: site.current.spec,
      version: site.current.version,
      publishedVersion: site.publishedVersion,
      companyId: site.companyId,
    };
  } catch {
    notFound();
  }
}

/**
 * The open comments of a site's review, for the comments strip in the editor.
 * Only the agency (an administrator or a team member) gets them: a client is
 * never given the strip, so nothing is read for one. `null` where there are
 * none to handle or they cannot be read (the editor then has no strip).
 */
export async function loadEditorComments(siteId: string, companyId: string) {
  const viewer = await resolveViewer();
  if (!viewer || viewer.role === "client") return null;
  const outcome = await listCommentThreads(viewer, { companyId, siteId });
  if (!outcome.ok) return null;
  const threads = outcome.threads.filter((t) => t.resolvedAt === null);
  return threads.length === 0 ? null : threads;
}

/**
 * What the signed-in person may try in the editor (P5.7), from the same rights
 * the server checks a save against. A person with no standing here (not a
 * member, or the site is not found) can look but not change: the site itself
 * is a 404 for them already.
 */
export async function loadEditorRights(siteId: string): Promise<EditorRights> {
  const actor = await actorOrNotFound();
  const loaded = await loadSaveRights(actor.db, {
    organisationId: actor.organisationId,
    siteId,
    userId: actor.authorId,
  }).catch(() => null);
  if (loaded?.kind === "ok") return editorRights(loaded.rights);
  return editorRights({
    role: "team",
    assigned: false,
    capabilities: [],
    sectionLimit: null,
  });
}

/** The actor's upload limit and what its organisation has stored, for the picker (P4.4). */
export async function loadMediaLimits() {
  const actor = await actorOrNotFound();
  const settings = await getOrganisationSettings(
    actor.db,
    actor.organisationId,
  ).catch(() => null);
  const usedBytes = await orgStorageUsage(actor.db, actor.organisationId).catch(
    () => null,
  );
  return {
    maxUploadBytes: uploadLimitBytes(settings?.limits.maxUploadMb),
    usedBytes,
  };
}

/**
 * The stored answers of a site for the edit-answers screen (P4.11).
 * `answers` is `null` for a site with none (a URL or legacy site).
 */
export async function loadStoredAnswers(siteId: string) {
  const actor = await actorOrNotFound();
  if (!UUID.test(siteId)) notFound();
  try {
    await loadStoredSite(siteId);
    return await getQuestionnaireAnswers(actor.db, {
      organisationId: actor.organisationId,
      siteId,
    });
  } catch {
    notFound();
  }
}
