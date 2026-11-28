import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { e2eActor } from "@/crm/generation/e2e-actor";
import { uploadLimitBytes } from "@/crm/media/limits";
import { orgStorageUsage } from "@/crm/media/uploads";
import { getOrganisationSettings } from "@/crm/organisation-settings-repository";
import { getQuestionnaireAnswers } from "@/crm/questionnaire-repository";
import { getSite } from "@/crm/site-repository";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The current spec and version of a STORED site for the editor shell (P4.1, P4.7): the one place
 * the editor's dev address reads the database, and a 404 unless every switch
 * is on, exactly like `/dev/stored` (P3.9): the `/dev/*` previews
 * (`ENABLE_DEV_PREVIEWS=true`) AND the test actor (`e2e-actor.ts`: its own
 * flag, never on Vercel, a database on this machine). It reads only the test
 * actor's own organisation, so it cannot show anyone else's site. A site that
 * does not exist is a 404.
 *
 * `src/proxy.ts` answers the real 404 status for the switched-off cases
 * before this runs (a `notFound()` here arrives after the response has
 * started, so it is a 404 page with status 200); this is the second line.
 * P5.1 replaces the actor with the signed-in person and the real address.
 */
export async function loadStoredSite(siteId: string) {
  if (!devPreviewsEnabled()) notFound();
  const actor = e2eActor();
  if (!actor || !UUID.test(siteId)) notFound();
  try {
    const site = await getSite(actor.db, {
      organisationId: actor.organisationId,
      siteId,
    });
    return { spec: site.current.spec, version: site.current.version };
  } catch {
    notFound();
  }
}

/** Just the spec of `loadStoredSite`. */
export async function loadStoredSpec(siteId: string) {
  return (await loadStoredSite(siteId)).spec;
}

/** The actor's upload limit and what its organisation has stored, for the picker (P4.4). */
export async function loadMediaLimits() {
  if (!devPreviewsEnabled()) notFound();
  const actor = e2eActor();
  if (!actor) notFound();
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
 * The stored answers of a site for the edit-answers screen (P4.11): same
 * switches and same organisation as `loadStoredSite`. `answers` is `null` for a
 * site with none (a URL or legacy site); a site that does not exist is a 404.
 */
export async function loadStoredAnswers(siteId: string) {
  if (!devPreviewsEnabled()) notFound();
  const actor = e2eActor();
  if (!actor || !UUID.test(siteId)) notFound();
  try {
    return await getQuestionnaireAnswers(actor.db, {
      organisationId: actor.organisationId,
      siteId,
    });
  } catch {
    notFound();
  }
}
