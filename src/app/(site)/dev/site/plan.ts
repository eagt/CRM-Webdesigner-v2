import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { planPage, siteCss, type PagePlan } from "@/renderer";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureNames, loadFixture } from "./fixtures";
import { STYLED_FIXTURE } from "./styled-site";

/**
 * The fixtures the dev site draws: all but `styled-themes`. That one has
 * styled words, which are marks in the text until `finishMarkup` turns the
 * finished HTML into spans; this route renders through React and cannot (a
 * Server Component may not import `react-dom/server`), so it would show the
 * marks. Its tests serve `renderPageHtml` instead, and the editor shows it.
 */
const siteFixtureNames = () =>
  fixtureNames().filter((fixture) => fixture !== STYLED_FIXTURE);

/**
 * Every `{ fixture, slug }` the dev site has, for `generateStaticParams`.
 * Without `ENABLE_DEV_PREVIEWS=true` (`src/app/dev-previews.ts`) the dev site
 * is not built: Cache Components needs at least one param, so the one given
 * is a fixture that does not exist, rendered as a 404.
 */
export function allParams() {
  if (!devPreviewsEnabled()) return [{ fixture: "off", slug: [] as string[] }];
  return siteFixtureNames().flatMap((fixture) =>
    (loadFixture(fixture)?.pages ?? []).map((page) => ({
      fixture,
      slug: page.slug === "" ? [] : page.slug.split("/"),
    })),
  );
}

/**
 * The plan and stylesheet for a request, or a 404 for a fixture or page that
 * does not exist, and for everything while the previews are off.
 */
export function planFor(fixture: string, slug: string[] | undefined) {
  if (!devPreviewsEnabled()) notFound();
  const spec = siteFixtureNames().includes(fixture)
    ? loadFixture(fixture)
    : undefined;
  const pageSlug = (slug ?? []).join("/");
  if (!spec || !spec.pages.some((page) => page.slug === pageSlug)) notFound();
  const plan: PagePlan = planPage(spec, pageSlug, {
    basePath: `/dev/site/${fixture}`,
  });
  return { plan, css: siteCss(spec.design.tokens, readSectionCss()) };
}
