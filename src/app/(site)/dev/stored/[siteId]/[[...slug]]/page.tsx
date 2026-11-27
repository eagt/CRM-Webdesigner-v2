import type { Metadata } from "next";
import { PageBody } from "@/renderer";
import { allParams, storedPlanFor } from "../../plan";

/**
 * A stored site's page as the renderer draws it: `/dev/stored/<site id>`,
 * `/dev/stored/<site id>/about` (P3.9). A testing aid, served only to the
 * end-to-end test (`../../plan.ts`), and kept out of search engines.
 */
export const generateStaticParams = allParams;

// A stored site is read when it is asked for, so the route is allowed to block
// (Cache Components): this is a testing aid, not a page people wait on.
export const instant = false;

export async function generateMetadata({
  params,
}: PageProps<"/dev/stored/[siteId]/[[...slug]]">): Promise<Metadata> {
  const { siteId, slug } = await params;
  const { head } = (await storedPlanFor(siteId, slug)).plan;
  return {
    title: head.title,
    description: head.description,
    robots: { index: false, follow: false },
    icons: head.favicon ? { icon: head.favicon } : undefined,
  };
}

export default async function StoredSitePage({
  params,
}: PageProps<"/dev/stored/[siteId]/[[...slug]]">) {
  const { siteId, slug } = await params;
  return <PageBody plan={(await storedPlanFor(siteId, slug)).plan} />;
}
