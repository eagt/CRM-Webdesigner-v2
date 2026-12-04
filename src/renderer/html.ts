import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import { siteCss } from "./css";
import { planPage, siteSlugs, type RenderOptions } from "./page";
import { PageDocument } from "./SitePage";
import { finishMarkup } from "./text-runs";

/**
 * The static HTML of a page (P2.8). Server side and build time only: it
 * imports `react-dom/server`, so it is not in `@/renderer` (a Server Component
 * may not import that package). Import it from `@/renderer/html`.
 */

export interface HtmlOptions extends RenderOptions {
  /**
   * The text of the section stylesheets, in `sectionStylesheets` order.
   * `readSectionCss()` in `@/renderer/section-css` reads them from disk.
   */
  sectionCss: readonly string[];
  /** Link to a stylesheet file instead of writing a `<style>` element. */
  stylesheetHref?: string;
}

/** Throws a `ZodError` when `input` is not a valid current-version spec. */
export function parseSiteSpec(input: unknown): SiteSpec {
  return siteSpecSchema.parse(input);
}

/**
 * One page as a complete HTML document (with `<!DOCTYPE html>`). `input` is
 * parsed with `siteSpecSchema` first, so nothing unvalidated reaches the
 * output. Deterministic: the same spec and options give the same bytes, and
 * nothing is read from the network, the clock or a database.
 */
export function renderPageHtml(
  input: unknown,
  slug: string,
  options: HtmlOptions,
): string {
  return renderParsed(parseSiteSpec(input), slug, options);
}

function renderParsed(
  spec: SiteSpec,
  slug: string,
  options: HtmlOptions,
): string {
  const plan = planPage(spec, slug, options);
  const css = siteCss(spec.design.tokens, options.sectionCss);
  const markup = renderToStaticMarkup(
    createElement(PageDocument, {
      plan,
      css,
      stylesheetHref: options.stylesheetHref,
    }),
  );
  return `<!DOCTYPE html>${finishMarkup(markup)}`;
}

/**
 * Every page of the site as `{ slug, filePath, html }`: the spec's pages in
 * spec order, then the published posts' pages (P8.4a). Drafts have none.
 */
export function renderSiteHtml(
  input: unknown,
  options: HtmlOptions,
): { slug: string; filePath: string; html: string }[] {
  const spec = parseSiteSpec(input);
  return siteSlugs(spec).map((slug) => ({
    slug,
    filePath: planPage(spec, slug, options).filePath,
    html: renderParsed(spec, slug, options),
  }));
}
