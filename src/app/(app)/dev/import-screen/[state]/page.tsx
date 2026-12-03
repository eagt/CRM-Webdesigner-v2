import type { Metadata } from "next";
import { requireImportScreenState } from "../guard";
import { Preview } from "../Preview";
import { importScreenParams } from "../states";

/**
 * The site import screen with fixed data (P7.10): `/dev/import-screen/done`.
 * A development aid (the screenshot tests open it); it reads no site, talks to
 * no server and calls no AI, and search engines are kept out. It exists only
 * when `ENABLE_DEV_PREVIEWS=true` (`src/app/dev-previews.ts`); otherwise every
 * address here is a 404.
 */
export const metadata: Metadata = {
  title: "Import screen preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return importScreenParams();
}

export default async function ImportScreenPreviewPage({
  params,
}: PageProps<"/dev/import-screen/[state]">) {
  const { state } = await params;
  return <Preview state={requireImportScreenState(state)} />;
}
