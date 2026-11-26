import { PageStyles } from "@/renderer";
import { allParams, planFor } from "../../plan";

/**
 * The document of a rendered fixture: its own root layout (the site is not the
 * CRM app), so `<html lang>` is the spec's `meta.language` and the head holds
 * the font link and the stylesheet from `@/renderer`, like an exported page.
 * Title, description and the social tags come from `generateMetadata` in
 * `page.tsx`.
 */
export const generateStaticParams = allParams;

export default async function SiteLayout({
  children,
  params,
}: LayoutProps<"/dev/site/[fixture]/[[...slug]]">) {
  const { fixture, slug } = await params;
  const { plan, css } = planFor(fixture, slug);
  return (
    <html lang={plan.head.lang}>
      <head>
        <PageStyles head={plan.head} css={css} />
      </head>
      <body>{children}</body>
    </html>
  );
}
