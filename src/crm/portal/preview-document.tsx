import { renderToStaticMarkup } from "react-dom/server";
import {
  PageDocument,
  pageSlugs,
  planPage,
  siteCss,
  type PagePlan,
  finishMarkup,
} from "@/renderer";
import type { SiteSpec } from "@/spec";

/**
 * Where the previewed site is "mounted": every link between pages is written
 * under it (`/preview`, `/preview/about`), so the portal can tell a link to
 * another page from any other link and turn it into a page change.
 */
export const PORTAL_PREVIEW_BASE = "/preview";

export interface PortalDocument {
  /** The whole HTML document, for the `srcDoc` of the preview frame. */
  html: string;
  /** What was drawn. */
  plan: PagePlan;
  /** The page that was drawn (the home page when the asked-for one is not in the spec). */
  slug: string;
}

/**
 * One page of the spec as the real renderer draws it, the way a visitor will
 * see it: hidden sections are left out (the editor shows them, the client must
 * not see what the team has switched off). A slug the spec has no page for
 * falls back to the home page instead of throwing, because it comes from an
 * address a person can edit.
 */
export function renderPortalDocument(
  spec: SiteSpec,
  slug: string,
  sectionCss: readonly string[],
): PortalDocument {
  const shown = pageSlugs(spec).includes(slug) ? slug : "";
  const plan = planPage(spec, shown, {
    basePath: PORTAL_PREVIEW_BASE,
    layout: "pages",
  });
  const css = siteCss(spec.design.tokens, sectionCss);
  const markup = renderToStaticMarkup(<PageDocument plan={plan} css={css} />);
  return { html: `<!DOCTYPE html>${finishMarkup(markup)}`, plan, slug: shown };
}

/** The slug of the page a preview link points at, or `null` for any other link. */
export function portalSlugOfHref(href: string | null): string | null {
  if (href === null) return null;
  const path = href.split(/[?#]/, 1)[0];
  if (path === PORTAL_PREVIEW_BASE || path === `${PORTAL_PREVIEW_BASE}/`) {
    return "";
  }
  if (!path.startsWith(`${PORTAL_PREVIEW_BASE}/`)) return null;
  return path.slice(PORTAL_PREVIEW_BASE.length + 1).replace(/\/+$/, "");
}
