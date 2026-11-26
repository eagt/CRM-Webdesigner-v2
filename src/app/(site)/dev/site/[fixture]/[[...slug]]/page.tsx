import type { Metadata } from "next";
import { PageBody } from "@/renderer";
import { allParams, planFor } from "../../plan";

/**
 * A fixture spec rendered as a site page: `/dev/site/valid-studio`,
 * `/dev/site/valid-studio/about`. Every page is generated when the app is built,
 * so nothing is read or called per request. A development aid (it is also what
 * the screenshot and end-to-end tests open), so search engines are kept out.
 */
export const generateStaticParams = allParams;

export async function generateMetadata({
  params,
}: PageProps<"/dev/site/[fixture]/[[...slug]]">): Promise<Metadata> {
  const { fixture, slug } = await params;
  const { head } = planFor(fixture, slug).plan;
  return {
    title: head.title,
    description: head.description,
    robots: { index: false, follow: false },
    icons: head.favicon ? { icon: head.favicon } : undefined,
    openGraph: {
      type: "website",
      siteName: head.siteName,
      title: head.title,
      description: head.description,
      images: head.ogImage
        ? [{ url: head.ogImage.url, alt: head.ogImage.alt }]
        : undefined,
    },
  };
}

export default async function SitePage({
  params,
}: PageProps<"/dev/site/[fixture]/[[...slug]]">) {
  const { fixture, slug } = await params;
  return <PageBody plan={planFor(fixture, slug).plan} />;
}
