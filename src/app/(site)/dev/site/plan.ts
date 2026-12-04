import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { planPage, siteCss, siteSlugs, type PagePlan } from "@/renderer";
import { readSectionCss } from "@/renderer/section-css";
import { DARK_LOGO_FIXTURE } from "./dark-logo-site";
import { fixtureNames, loadFixture } from "./fixtures";
import { ONE_PAGE_FIXTURE } from "./one-page-site";
import { STYLED_FIXTURE } from "./styled-site";

/**
 * The fixtures the dev site draws: all but three, which need the finished
 * document of `renderPageHtml`. This route renders through React (a Server
 * Component may not import `react-dom/server`) and writes no page script.
 * `styled-themes` has styled words, marks in the text until `finishMarkup`
 * turns them into spans; `one-page` needs `ONE_PAGE_SCRIPT` for its menu;
 * `dark-logo` needs `THEME_SCRIPT` for its switch. Their tests serve
 * `renderPageHtml` instead, and the editor shows all three.
 */
const EDITOR_ONLY = new Set([
  STYLED_FIXTURE,
  ONE_PAGE_FIXTURE,
  DARK_LOGO_FIXTURE,
]);
const siteFixtureNames = () =>
  fixtureNames().filter((fixture) => !EDITOR_ONLY.has(fixture));

/**
 * Every `{ fixture, slug }` the dev site has, for `generateStaticParams`.
 * Without `ENABLE_DEV_PREVIEWS=true` (`src/app/dev-previews.ts`) the dev site
 * is not built: Cache Components needs at least one param, so the one given
 * is a fixture that does not exist, rendered as a 404.
 */
export function allParams() {
  if (!devPreviewsEnabled()) return [{ fixture: "off", slug: [] as string[] }];
  // `siteSlugs`: the pages, then the published posts' pages (P8.4a).
  return siteFixtureNames().flatMap((fixture) => {
    const spec = loadFixture(fixture);
    return (spec ? siteSlugs(spec) : []).map((slug) => ({
      fixture,
      slug: slug === "" ? [] : slug.split("/"),
    }));
  });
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
  if (!spec || !siteSlugs(spec).includes(pageSlug)) notFound();
  const plan: PagePlan = planPage(spec, pageSlug, {
    basePath: `/dev/site/${fixture}`,
  });
  return { plan, css: siteCss(spec.design.tokens, readSectionCss()) };
}
