import type { Metadata } from "next";
import { requireImportPreviewState } from "../guard";
import { Preview } from "../Preview";
import { importPreviewParams } from "../states";

/**
 * The confirm step of the site import with fixed data (P7.5):
 * `/dev/site-import/suggested`. A development aid (the screenshot tests open
 * it); it reads no site, talks to no server and calls no AI, and search
 * engines are kept out. It exists only when `ENABLE_DEV_PREVIEWS=true`
 * (`src/app/dev-previews.ts`); otherwise every address here is a 404.
 */
/**
 * A blocking route on purpose (X.31): the page itself decides whether the
 * preview exists (404 when previews are off or the state is unknown), so the
 * status must be known before anything streams. Next's instant-navigation
 * check would otherwise ask for a Suspense boundary around `params`.
 */
export const instant = false;

export const metadata: Metadata = {
  title: "Site import preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return importPreviewParams();
}

export default async function SiteImportPreviewPage({
  params,
}: PageProps<"/dev/site-import/[state]">) {
  const { state } = await params;
  return <Preview state={requireImportPreviewState(state)} />;
}
