import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { loadFixture } from "@/app/(site)/dev/site/fixtures";
import { readSectionCss } from "@/renderer/section-css";
import { LinksPreview, type LinksState } from "./LinksPreview";

/**
 * The editor's links on fixed data: `/dev/editor/links/working` and
 * `/dev/editor/links/blocked` (P5.1a), for the screenshot tests. Like the
 * other `/dev` previews it exists only when `ENABLE_DEV_PREVIEWS=true`, reads
 * nothing and calls no server. The fixed editor itself
 * (`/dev/editor/fixture/<name>`) has no links and is unchanged.
 */
/**
 * A blocking route on purpose (X.31): the page itself decides whether the
 * preview exists (404 when previews are off or the state is unknown), so the
 * status must be known before anything streams. Next's instant-navigation
 * check would otherwise ask for a Suspense boundary around `params`.
 */
export const instant = false;

export const metadata: Metadata = {
  title: "Editor links preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const STATES: readonly LinksState[] = ["working", "blocked"];

export function generateStaticParams() {
  // As the other previews: one placeholder param when the flag is off.
  if (!devPreviewsEnabled()) return [{ state: "off" }];
  return STATES.map((state) => ({ state }));
}

export default async function EditorLinksPage({
  params,
}: PageProps<"/dev/editor/links/[state]">) {
  const { state } = await params;
  if (!devPreviewsEnabled()) notFound();
  const known = STATES.find((s) => s === state);
  const spec = loadFixture("valid-studio");
  if (!known || !spec) notFound();
  return (
    <LinksPreview spec={spec} sectionCss={readSectionCss()} state={known} />
  );
}
