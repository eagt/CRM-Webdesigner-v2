import { renderToStaticMarkup } from "react-dom/server";
import {
  finishMarkup,
  PageDocument,
  planPage,
  planPostPreview,
  siteCss,
  type PagePlan,
} from "@/renderer";
import type { SiteSpec } from "@/spec";

/**
 * Where the previewed site is "mounted": every link between pages is written
 * under it (`/preview`, `/preview/about`), so the preview can tell a link to
 * another page from any other link and turn it into a selection.
 */
export const PREVIEW_BASE = "/preview";

export interface PreviewDocument {
  /** The whole HTML document, for the `srcDoc` of the preview frame. */
  html: string;
  /** What was drawn: `plan.main` then `plan.footers` are the sections in the frame. */
  plan: PagePlan;
}

/**
 * One page of the spec as the real renderer draws it (`PageDocument`, the same
 * component the live site and the export use), with the stylesheet from the
 * spec's tokens. Hidden sections are drawn too (`includeHidden`), because the
 * team must see and be able to bring back a section the live site leaves out.
 *
 * `sectionCss` is the text of the section stylesheets. Reading them needs the
 * file system (`readSectionCss`, Node only), so the server reads them and
 * hands the text to the browser; everything else here is pure and runs in the
 * browser, so a change to the spec can be shown without asking the server.
 *
 * `theme` (P3.20a) shows a site with a dark theme in that theme: the frame runs
 * no script, so it is written on the page.
 *
 * `postId` (P8.5b) shows that post's page instead of the page `slug`.
 *
 * Throws a `RangeError` for a slug the spec has no page for.
 */
export function renderPreviewDocument(
  spec: SiteSpec,
  slug: string,
  sectionCss: readonly string[],
  options: { theme?: "light" | "dark"; postId?: string | null } = {},
): PreviewDocument {
  const render = { includeHidden: true, basePath: PREVIEW_BASE };
  // P8.5b: a post's own page, drafts too (the editor only; the site and the
  // export plan published posts alone).
  const plan = options.postId
    ? planPostPreview(spec, options.postId, render)
    : planPage(spec, slug, render);
  const fonts = Object.values(spec.design.tokens.fonts)
    .filter((font) => font.source === "upload" && font.file)
    .map(
      (font) =>
        `@font-face{font-family:"${font.family}";font-style:normal;font-weight:400;font-display:swap;src:url("${font.file!.url}") format("woff2")}`,
    )
    .join("\n");
  const baseCss = siteCss(spec.design.tokens, sectionCss);
  const css = fonts ? `${fonts}\n${baseCss}` : baseCss;
  const markup = renderToStaticMarkup(
    <PageDocument plan={plan} css={css} theme={options.theme} />,
  );
  return { html: `<!DOCTYPE html>${finishMarkup(markup)}`, plan };
}
