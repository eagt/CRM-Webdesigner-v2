import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import authStyles from "@/crm/auth/auth.module.css";
import { ExportPreview } from "@/crm/export/ExportPreview";
import {
  EXPORT_PREVIEW_STATES,
  type ExportPreviewState,
} from "@/crm/export/preview-states";

/**
 * The export screen with fixed data: `/dev/export/<state>` (P9.8b). A
 * development aid for the screenshot and end-to-end tests: nothing is read
 * from a database and no session is needed. It exists only when
 * `ENABLE_DEV_PREVIEWS=true`; otherwise every address here is a 404.
 */
export const metadata: Metadata = {
  title: "Export preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const isState = (value: string): value is ExportPreviewState =>
  (EXPORT_PREVIEW_STATES as readonly string[]).includes(value);

export function generateStaticParams() {
  if (!devPreviewsEnabled()) return [{ state: "off" }];
  return EXPORT_PREVIEW_STATES.map((state) => ({ state }));
}

export default async function ExportPreviewPage({
  params,
}: PageProps<"/dev/export/[state]">) {
  const { state } = await params;
  if (!devPreviewsEnabled() || !isState(state)) notFound();
  return (
    <main id="main" className={`${authStyles.page} ${authStyles.wide}`}>
      <h1 className={authStyles.title}>Fennel &amp; Flour Bakery</h1>
      <ExportPreview state={state} />
    </main>
  );
}
