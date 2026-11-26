import { SectionView } from "@/sections";
import type { PageHead } from "./head";
import type { PagePlan } from "./page";
import { pageText } from "./strings";

/**
 * The id of `<main>`: the target of the skip link. One per page, so a fixed
 * value is safe.
 */
export const MAIN_ID = "main";

/**
 * The body of a page: the skip link (always the first focusable element), the
 * header navigation (when the spec has one), the sections in `<main>`, then the
 * footer sections. The hero's heading is the page's one `h1`; the footer is the
 * `contentinfo` landmark, so footers sit after `<main>`, not inside it. Renders
 * on the server and in the editor preview alike; it reads only the plan.
 */
export function PageBody({ plan }: { plan: PagePlan }) {
  const { navigation, head, homeHref, main, footers, context } = plan;
  return (
    <>
      <a className="skip-link" href={`#${MAIN_ID}`}>
        {pageText.skipToContent}
      </a>
      {navigation.length > 0 ? (
        <header className="site-header">
          <a className="site-header__link site-header__name" href={homeHref}>
            {head.siteName}
          </a>
          <nav aria-label={pageText.mainNav}>
            {/* role="list": Safari drops the list semantics of a list with no markers. */}
            <ul className="site-header__list" role="list">
              {navigation.map((item) => (
                <li key={`${item.label}|${item.href}`}>
                  <a
                    className="site-header__link"
                    href={item.href}
                    aria-current={item.current ? "page" : undefined}
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </header>
      ) : null}
      {/* tabIndex -1: the skip link moves focus here, in every browser. */}
      <main id={MAIN_ID} className="site-main" tabIndex={-1}>
        {main.map((section) => (
          <SectionView key={section.id} section={section} context={context} />
        ))}
      </main>
      {footers.map((section) => (
        <SectionView key={section.id} section={section} context={context} />
      ))}
    </>
  );
}

export interface StylesProps {
  head: PageHead;
  css: string;
  stylesheetHref?: string;
}

/**
 * The font link (live site and preview only: `head.fontsHref` is `null` for
 * the export) and the site stylesheet. Alone, so a host that owns `<html>`
 * (the Next app's dev site) can put exactly these in its head.
 */
export function PageStyles({ head, css, stylesheetHref }: StylesProps) {
  return (
    <>
      {head.fontsHref ? (
        <>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link
            rel="preconnect"
            href="https://fonts.gstatic.com"
            crossOrigin=""
          />
          <link rel="stylesheet" href={head.fontsHref} />
        </>
      ) : null}
      {stylesheetHref ? (
        <link rel="stylesheet" href={stylesheetHref} />
      ) : (
        // Our own CSS text (token values are validated, the section files are
        // static; `siteCss` refuses a closing style tag). React would escape
        // `>` in a text child, which breaks child selectors.
        <style dangerouslySetInnerHTML={{ __html: css }} />
      )}
    </>
  );
}

export interface DocumentProps {
  plan: PagePlan;
  /**
   * The whole stylesheet (`siteCss`). Written into a `<style>` element, or,
   * when `stylesheetHref` is set, not written at all: the page links to the
   * file at that address instead (the export writes the same text there).
   */
  css: string;
  stylesheetHref?: string;
}

/** The full page: `<html>` with its head and body. Add `<!DOCTYPE html>` in front when writing it out. */
export function PageDocument({ plan, css, stylesheetHref }: DocumentProps) {
  const { head } = plan;
  return (
    <html lang={head.lang}>
      {/* Our own document (the export writes it to a file), not a Next page. */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{head.title}</title>
        {head.description ? (
          <meta name="description" content={head.description} />
        ) : null}
        {head.noIndex ? <meta name="robots" content="noindex" /> : null}
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content={head.siteName} />
        <meta property="og:title" content={head.title} />
        {head.description ? (
          <meta property="og:description" content={head.description} />
        ) : null}
        {head.ogImage ? (
          <>
            <meta property="og:image" content={head.ogImage.url} />
            {head.ogImage.alt ? (
              <meta property="og:image:alt" content={head.ogImage.alt} />
            ) : null}
            <meta name="twitter:card" content="summary_large_image" />
          </>
        ) : null}
        {head.favicon ? <link rel="icon" href={head.favicon} /> : null}
        <PageStyles head={head} css={css} stylesheetHref={stylesheetHref} />
      </head>
      <body>
        <PageBody plan={plan} />
      </body>
    </html>
  );
}
