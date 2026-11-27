import { PageStyles } from "@/renderer";
import { allParams, storedPlanFor } from "../../plan";

/**
 * The document of a stored site's preview, like `/dev/site`'s: its own root
 * layout, `<html lang>` from the spec, the font link and stylesheet from
 * `@/renderer`. See `../../plan.ts` for who may see it.
 */
export const generateStaticParams = allParams;

// A stored site is read when it is asked for, so the route is allowed to block
// (Cache Components): this is a testing aid, not a page people wait on.
export const instant = false;

export default async function StoredSiteLayout({
  children,
  params,
}: LayoutProps<"/dev/stored/[siteId]/[[...slug]]">) {
  const { siteId, slug } = await params;
  const { plan, css } = await storedPlanFor(siteId, slug);
  return (
    <html lang={plan.head.lang}>
      <head>
        <PageStyles head={plan.head} css={css} />
      </head>
      <body>{children}</body>
    </html>
  );
}
