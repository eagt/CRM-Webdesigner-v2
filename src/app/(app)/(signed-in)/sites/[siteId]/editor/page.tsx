import type { Metadata } from "next";
import { Suspense } from "react";
import { signOutAction } from "@/crm/auth/actions";
import { EditorWithUploads } from "@/editor/EditorWithUploads";
import { readSectionCss } from "@/renderer/section-css";
import { loadEditorRights, loadMediaLimits, loadStoredSite } from "../../load";

/**
 * The editor shell on a stored site: `/sites/<site id>/editor` (P4.1; a real,
 * signed-in address since P5.1). Only a signed-in person sees it, and only a
 * site of their own organisation (`../../load.ts`). Kept out of search
 * engines. A build lists one placeholder; every real site is read when it is
 * asked for.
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
  params: PageProps<"/sites/[siteId]/editor">["params"];
}) {
  const { siteId } = await params;
  const { spec, version } = await loadStoredSite(siteId);
  const limits = await loadMediaLimits();
  const rights = await loadEditorRights(siteId);
  return (
    <EditorWithUploads
      spec={spec}
      sectionCss={readSectionCss()}
      site={{ siteId, version }}
      rights={rights}
      siteLinks={{
        answersHref: `/sites/${encodeURIComponent(siteId)}/answers`,
        accountHref: "/account",
        signOut: signOutAction,
      }}
      {...limits}
    />
  );
}

export default function EditorStoredPage({
  params,
}: PageProps<"/sites/[siteId]/editor">) {
  return (
    // The site is stored data, read per request, so it streams in.
    <Suspense fallback={<p role="status">Loading the editor…</p>}>
      <StoredEditor params={params} />
    </Suspense>
  );
}
