import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { EditAnswersScreen } from "@/crm/edit-answers/EditAnswersScreen";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import { PREVIEW_ANSWERS } from "../../../generation/states";

/**
 * The edit-answers screen with fixed data: `/dev/answers/fixture/with-answers`
 * and `/dev/answers/fixture/none` (P4.11). A development aid for the screenshot
 * tests: no host, so saving and writing again are unavailable here, and no
 * server, database or AI is touched. It exists only when
 * `ENABLE_DEV_PREVIEWS=true`; otherwise every address here is a 404.
 */
/**
 * A blocking route on purpose (X.31): the page itself decides whether the
 * preview exists (404 when previews are off or the state is unknown), so the
 * status must be known before anything streams. Next's instant-navigation
 * check would otherwise ask for a Suspense boundary around `params`.
 */
export const instant = false;

export const metadata: Metadata = {
  title: "Edit answers preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const STATES = ["with-answers", "none"] as const;

export function generateStaticParams() {
  if (!devPreviewsEnabled()) return [{ state: "off" }];
  return STATES.map((state) => ({ state }));
}

export default async function AnswersPreviewPage({
  params,
}: PageProps<"/dev/answers/fixture/[state]">) {
  const { state } = await params;
  if (!devPreviewsEnabled() || !STATES.some((s) => s === state)) notFound();
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>Edit the questionnaire answers</h1>
      <EditAnswersScreen
        siteId="6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f"
        version={2}
        answers={state === "none" ? null : PREVIEW_ANSWERS}
      />
    </main>
  );
}
