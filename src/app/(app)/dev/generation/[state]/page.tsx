import type { Metadata } from "next";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { requirePreviewState } from "../guard";
import { Preview } from "../Preview";
import { PREVIEW_STATES } from "../states";

/**
 * A state of the generation screen with fixed data: `/dev/generation/done`. A
 * development aid (the screenshot tests open it); it talks to no server and
 * calls no AI, and search engines are kept out. It exists only when
 * `ENABLE_DEV_PREVIEWS=true` (`src/app/dev-previews.ts`); otherwise every
 * address here is a 404 and nothing is prerendered.
 */
/**
 * A blocking route on purpose (X.31): the page itself decides whether the
 * preview exists (404 when previews are off or the state is unknown), so the
 * status must be known before anything streams. Next's instant-navigation
 * check would otherwise ask for a Suspense boundary around `params`.
 */
export const instant = false;

export const metadata: Metadata = {
  title: "Generation screen preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  // Cache Components needs at least one param to check the route at build
  // time, so without the flag the one param is a name no state has: it is
  // rendered as a 404 and no real state is built.
  if (!devPreviewsEnabled()) return [{ state: "off" }];
  return Object.keys(PREVIEW_STATES).map((state) => ({ state }));
}

export default async function GenerationPreviewPage({
  params,
}: PageProps<"/dev/generation/[state]">) {
  const { state } = await params;
  return <Preview state={requirePreviewState(state)} />;
}
