import type { Metadata } from "next";
import { Suspense } from "react";
import { EditorWithUploads } from "@/editor/EditorWithUploads";
import { readSectionCss } from "@/renderer/section-css";
import { loadMediaLimits, loadStoredSite } from "../load";

/**
 * The editor shell on a STORED site: `/dev/editor/stored/<site id>` (P4.1),
 * for the end-to-end test. Served only with the previews flag AND the test
 * actor (`../load.ts`), and kept out of search engines. A build lists one
 * placeholder; every real site is read when it is asked for.
 */
export const metadata: Metadata = {
  title: "Editor | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ siteId: "off" }];
}

async function StoredEditor({
  params,
}: {
  params: PageProps<"/dev/editor/stored/[siteId]">["params"];
}) {
  const { siteId } = await params;
  const { spec, version } = await loadStoredSite(siteId);
  const limits = await loadMediaLimits();
  return (
    <EditorWithUploads
      spec={spec}
      sectionCss={readSectionCss()}
      site={{ siteId, version }}
      {...limits}
    />
  );
}

export default function EditorStoredPage({
  params,
}: PageProps<"/dev/editor/stored/[siteId]">) {
  return (
    // The site is stored data, read per request, so it streams in.
    <Suspense fallback={<p role="status">Loading the editor…</p>}>
      <StoredEditor params={params} />
    </Suspense>
  );
}
