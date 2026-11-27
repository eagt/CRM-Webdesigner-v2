import { notFound } from "next/navigation";
import { cache } from "react";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { e2eActor } from "@/crm/generation/e2e-actor";
import { getSite } from "@/crm/site-repository";
import { planPage, siteCss, type PagePlan } from "@/renderer";
import { readSectionCss } from "@/renderer/section-css";

/**
 * The one address `generateStaticParams` gives, so a build lists a placeholder
 * and every real site is rendered when it is asked for (a site is stored data,
 * not something a build can know). Cache Components needs at least one param.
 */
export function allParams() {
  return [{ siteId: "off", slug: [] as string[] }];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The plan and stylesheet of a STORED site (its current version), for the
 * end-to-end test of the questionnaire path (P3.9). A 404 unless every
 * switch is on: the `/dev/*` previews (`ENABLE_DEV_PREVIEWS=true`) AND the
 * test actor (`e2e-actor.ts`: its own flag, outside Vercel, a database on this
 * machine). It reads only the test actor's own organisation, so it cannot show
 * anyone else's site. A site or page that does not exist is a 404.
 *
 * Cached for the request, because the layout and the page both ask.
 */
export const storedPlanFor = cache(
  async (siteId: string, slug: string[] | undefined) => {
    if (!devPreviewsEnabled()) notFound();
    const actor = e2eActor();
    if (!actor || !UUID.test(siteId)) notFound();

    let spec;
    try {
      ({
        current: { spec },
      } = await getSite(actor.db, {
        organisationId: actor.organisationId,
        siteId,
      }));
    } catch {
      notFound();
    }
    const pageSlug = (slug ?? []).join("/");
    if (!spec.pages.some((page) => page.slug === pageSlug)) notFound();
    const plan: PagePlan = planPage(spec, pageSlug, {
      basePath: `/dev/stored/${siteId}`,
    });
    return { plan, css: siteCss(spec.design.tokens, readSectionCss()) };
  },
);
