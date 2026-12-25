import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { loadFixture } from "@/app/(site)/dev/site/fixtures";
import { editorRights, type EditorRights } from "@/crm/save-permission";
import { EditorShell } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";

/**
 * The editor as it looks to people who may not use all of it:
 * `/dev/editor/rights/limited` (a team member limited to the first section of
 * the studio fixture, with no extra rights) and `/dev/editor/rights/client` (a
 * client, who can only look), for the screenshot tests (P5.7). Like the other
 * `/dev` previews it exists only when `ENABLE_DEV_PREVIEWS=true`, reads
 * nothing and calls no server. `/dev/editor/fixture/<name>` is unchanged: it
 * has no session and everything is open.
 */
/**
 * A blocking route on purpose (X.31): the page itself decides whether the
 * preview exists (404 when previews are off or the state is unknown), so the
 * status must be known before anything streams. Next's instant-navigation
 * check would otherwise ask for a Suspense boundary around `params`.
 */
export const instant = false;

export const metadata: Metadata = {
  title: "Editor rights preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const STATES = ["limited", "client"] as const;
type State = (typeof STATES)[number];

export function generateStaticParams() {
  // As the other previews: one placeholder param when the flag is off.
  if (!devPreviewsEnabled()) return [{ state: "off" }];
  return STATES.map((state) => ({ state }));
}

export default async function EditorRightsPage({
  params,
}: PageProps<"/dev/editor/rights/[state]">) {
  const { state } = await params;
  if (!devPreviewsEnabled()) notFound();
  const known = STATES.find((s): s is State => s === state);
  const spec = loadFixture("valid-studio");
  if (!known || !spec) notFound();
  const rights: EditorRights =
    known === "client"
      ? editorRights({
          role: "client",
          assigned: true,
          capabilities: [],
          sectionLimit: null,
        })
      : editorRights({
          role: "team",
          assigned: true,
          capabilities: [],
          sectionLimit: [spec.pages[0].sections[0].id],
        });
  return (
    <EditorShell spec={spec} sectionCss={readSectionCss()} rights={rights} />
  );
}
