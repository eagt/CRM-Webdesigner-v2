import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { fixtureNames, loadFixture } from "@/app/(site)/dev/site/fixtures";
import { withLocalSampleImages } from "@/app/(site)/dev/site/sample-media";
import { EditorShell } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";

/**
 * The editor shell on a fixed spec: `/dev/editor/fixture/valid-studio` (P4.1).
 * A development aid like `/dev/generation/<state>` and `/dev/site/<fixture>`:
 * the screenshot tests open it. It reads no database and calls no server, and
 * search engines are kept out. It exists only when `ENABLE_DEV_PREVIEWS=true`
 * (`src/app/dev-previews.ts`); otherwise every address here is a 404 and
 * nothing is prerendered.
 */
/**
 * A blocking route on purpose (X.31): the page itself decides whether the
 * preview exists (404 when previews are off or the state is unknown), so the
 * status must be known before anything streams. Next's instant-navigation
 * check would otherwise ask for a Suspense boundary around `params`.
 */
export const instant = false;

export const metadata: Metadata = {
  title: "Editor shell preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  // Cache Components needs at least one param to check the route at build
  // time, so without the flag the one param is a name no fixture has: it is
  // rendered as a 404 and no real fixture is built.
  if (!devPreviewsEnabled()) return [{ fixture: "off" }];
  return fixtureNames().map((fixture) => ({ fixture }));
}

export default async function EditorFixturePage({
  params,
}: PageProps<"/dev/editor/fixture/[fixture]">) {
  const { fixture } = await params;
  if (!devPreviewsEnabled()) notFound();
  const spec = loadFixture(fixture);
  if (!spec) notFound();
  return (
    <EditorShell
      spec={withLocalSampleImages(spec)}
      sectionCss={readSectionCss()}
    />
  );
}
