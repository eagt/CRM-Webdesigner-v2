import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Preview } from "../Preview";
import { PREVIEW_STATES, type PreviewState } from "../states";

/**
 * A state of the generation screen with fixed data: `/dev/generation/done`. A
 * development aid (the screenshot tests open it); it talks to no server and
 * calls no AI, and search engines are kept out.
 */
export const metadata: Metadata = {
  title: "Generation screen preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return Object.keys(PREVIEW_STATES).map((state) => ({ state }));
}

export default async function GenerationPreviewPage({
  params,
}: PageProps<"/dev/generation/[state]">) {
  const { state } = await params;
  if (!(state in PREVIEW_STATES)) notFound();
  return <Preview state={state as PreviewState} />;
}
