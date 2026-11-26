import { notFound } from "next/navigation";
import { planPage, siteCss, type PagePlan } from "@/renderer";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureNames, loadFixture } from "./fixtures";

/** Every `{ fixture, slug }` the dev site has, for `generateStaticParams`. */
export function allParams() {
  return fixtureNames().flatMap((fixture) =>
    (loadFixture(fixture)?.pages ?? []).map((page) => ({
      fixture,
      slug: page.slug === "" ? [] : page.slug.split("/"),
    })),
  );
}

/** The plan and stylesheet for a request, or a 404 for a fixture or page that does not exist. */
export function planFor(fixture: string, slug: string[] | undefined) {
  const spec = loadFixture(fixture);
  const pageSlug = (slug ?? []).join("/");
  if (!spec || !spec.pages.some((page) => page.slug === pageSlug)) notFound();
  const plan: PagePlan = planPage(spec, pageSlug, {
    basePath: `/dev/site/${fixture}`,
  });
  return { plan, css: siteCss(spec.design.tokens, readSectionCss()) };
}
