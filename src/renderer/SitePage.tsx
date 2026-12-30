import type { CSSProperties } from "react";
import { BlogPostView, SectionView } from "@/sections";
import { markSection } from "./text-runs";
import { sectionThemeColours, type Section, type SectionStyle } from "@/spec";
import type { PageHead } from "./head";
import type { PagePlan, SitePalette } from "./page";
import { pageText } from "./strings";
import { ONE_PAGE_SCRIPT } from "./one-page";
import { THEME_SCRIPT } from "./theme";
import { fontStack } from "./tokens-css";

/**
 * The id of `<main>`: the target of the skip link. One per page, so a fixed
 * value is safe.
 */
export const MAIN_ID = "main";

/** The class of a logo size (P3.19); `md`, the default, has none. */
const logoSizeClass = (size: "sm" | "md" | "lg" | undefined) =>
  size && size !== "md" ? `site-header__logo--${size}` : "";

/**
 * The body of a page: the skip link (always the first focusable element), the
 * header navigation (when the spec has one), the sections in `<main>`, then the
 * footer sections. The hero's heading is the page's one `h1`; the footer is the
 * `contentinfo` landmark, so footers sit after `<main>`, not inside it. Renders
 * on the server and in the editor preview alike; it reads only the plan.
 */
export function PageBody({ plan }: { plan: PagePlan }) {
  const {
    navigation,
    head,
    homeHref,
    main,
    groups,
    footers,
    context,
    palette,
    post,
  } = plan;
  const drawn = (section: Section) => (
    <StyledSection key={section.id} section={section} palette={palette}>
      <SectionView section={markSection(section, palette)} context={context} />
    </StyledSection>
  );
  return (
    <>
      <a className="skip-link" href={`#${MAIN_ID}`}>
        {pageText.skipToContent}
      </a>
      {navigation.length > 0 || head.themeSwitch ? (
        <header {...headerLook(head, palette)}>
          <HeaderContent contained={head.headerStyle?.width === "content"}>
            <a className="site-header__link site-header__name" href={homeHref}>
              {head.logo ? (
                // The site name next to it is the link's name, so the picture
                // adds nothing for a screen reader: empty alt text.
                // eslint-disable-next-line @next/next/no-img-element -- plain <img>: the export has no image server
                <img
                  className={[
                    "site-header__logo",
                    // With a dark logo (P3.21) the stylesheet hides this one in
                    // the dark theme; without one the class is not written.
                    head.darkLogo ? "site-header__logo--light" : "",
                    head.logo.backgroundColor
                      ? "site-header__logo--filled"
                      : "",
                    logoSizeClass(head.logo.size),
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={
                    head.logo.backgroundColor
                      ? ({
                          "--logo-background": head.logo.backgroundColor,
                        } as CSSProperties)
                      : undefined
                  }
                  src={head.logo.url}
                  alt=""
                  width={head.logo.width}
                  height={head.logo.height}
                />
              ) : null}
              {head.darkLogo ? (
                // The logo for the dark theme (P3.21): shown instead of the one
                // above while the site is dark, by the stylesheet alone, so it
                // needs no script. The logo's size, not its background colour.
                // eslint-disable-next-line @next/next/no-img-element -- plain <img>: the export has no image server
                <img
                  className={[
                    "site-header__logo",
                    "site-header__logo--dark",
                    logoSizeClass(head.logo?.size),
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  src={head.darkLogo.url}
                  alt=""
                  width={head.darkLogo.width}
                  height={head.darkLogo.height}
                />
              ) : null}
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
            {head.themeSwitch ? <ThemeToggle /> : null}
          </HeaderContent>
        </header>
      ) : null}
      {/* tabIndex -1: the skip link moves focus here, in every browser. */}
      <main id={MAIN_ID} className="site-main" tabIndex={-1}>
        {groups
          ? groups.map((group) => (
              <div
                key={group.id}
                id={group.id}
                className="page-group"
                data-page-group=""
              >
                {group.sections.map(drawn)}
              </div>
            ))
          : main.map(drawn)}
        {post ? <BlogPostView post={post} context={context} /> : null}
      </main>
      {footers.map((section) => (
        <StyledSection key={section.id} section={section} palette={palette}>
          <SectionView
            section={markSection(section, palette)}
            context={context}
          />
        </StyledSection>
      ))}
    </>
  );
}

/**
 * A section's own look (P3.16). A section with no style is drawn as it is: no
 * wrapper, no attribute. With one, a wrapper around that section only sets the
 * chosen parts as the same custom properties the whole site reads
 * (`--color-background`, `--color-text`, `--color-primary`, `--font-heading`,
 * `--font-body`) and picks the size rules by class, so the section's own
 * stylesheet needs no change. Every value was checked by the schema (a hex
 * colour, a listed font, a step of the scale), and the font stack is made the
 * way the site's own is.
 */
function StyledSection({
  section,
  palette,
  children,
}: {
  section: Section;
  palette: SitePalette;
  children: React.ReactNode;
}) {
  const style = section.style;
  if (!style) return <>{children}</>;
  const vars = colourVars(style, palette);
  if (style.headingFont) vars["--font-heading"] = fontStack(style.headingFont);
  if (style.bodyFont) vars["--font-body"] = fontStack(style.bodyFont);
  const classes = [
    "section-style",
    style.headingSize ? `section-style--heading-${style.headingSize}` : "",
    style.bodySize ? `section-style--body-${style.bodySize}` : "",
  ].filter(Boolean);
  return (
    <div
      className={classes.join(" ")}
      data-section-style=""
      style={Object.keys(vars).length > 0 ? (vars as CSSProperties) : undefined}
    >
      {children}
    </div>
  );
}

/**
 * The header's content, in the sections' own container when it is lined up
 * with them (X.14); otherwise straight in the header, as before.
 */
function HeaderContent({
  contained,
  children,
}: {
  contained: boolean;
  children: React.ReactNode;
}) {
  return contained ? (
    <div className="site-header__inner section-container">{children}</div>
  ) : (
    <>{children}</>
  );
}

/** The header's classes and variables: its sticky choice and own look (X.14). */
function headerLook(head: PageHead, palette: SitePalette) {
  const own = head.headerStyle;
  const vars = own ? colourVars(own, palette) : {};
  if (own?.font) {
    vars["--font-heading"] = fontStack(own.font);
    vars["--font-body"] = fontStack(own.font);
  }
  const className = [
    "site-header",
    head.stickyHeader ? "site-header--sticky" : "",
    own ? "section-style" : "",
    own?.textSize ? `site-header--text-${own.textSize}` : "",
    own?.height ? `site-header--${own.height}` : "",
    own?.width ? "site-header--contained" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    className,
    style: Object.keys(vars).length > 0 ? (vars as CSSProperties) : undefined,
  };
}

/** The colour variables of a section's or the header's own colours. */
function colourVars(
  style: SectionStyle,
  palette: SitePalette,
): Record<string, string> {
  const vars: Record<string, string> = {};
  if (palette.dark) {
    // A site with a dark theme (P3.20a): a colour that differs between the
    // themes is written as `var(--if-dark-…, light)`; the stylesheet fills
    // `--if-dark-…` from `--dark-…` only in the dark theme.
    const themed = sectionThemeColours(style, palette.light, palette.dark);
    const parts = [
      ["--color-background", "background", themed.background],
      ["--color-text", "text", themed.text],
      ["--color-primary", "button", themed.button],
    ] as const;
    for (const [name, part, colour] of parts) {
      if (!colour) continue;
      if (colour.dark === colour.light) {
        vars[name] = colour.light;
      } else {
        vars[name] = `var(--if-dark-${part},${colour.light})`;
        vars[`--dark-${part}`] = colour.dark;
      }
    }
  } else {
    if (style.backgroundColor)
      vars["--color-background"] = style.backgroundColor.toLowerCase();
    if (style.textColor) vars["--color-text"] = style.textColor.toLowerCase();
    if (style.buttonColor)
      vars["--color-primary"] = style.buttonColor.toLowerCase();
  }
  return vars;
}

/**
 * The theme switch (P3.13). Hidden until `THEME_SCRIPT` shows it, so a visitor
 * without JavaScript never sees a button that does nothing. A toggle button:
 * its name stays "Dark Theme" and `aria-pressed` says whether dark is on. The
 * icons are decorative; CSS shows the moon while it is light and the sun while
 * it is dark.
 */
function ThemeToggle() {
  const icon = {
    viewBox: "0 0 24 24",
    width: 24,
    height: 24,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  };
  return (
    <button
      type="button"
      className="theme-toggle"
      data-theme-toggle=""
      aria-pressed="false"
      aria-label={pageText.themeToggle}
      hidden
    >
      <svg {...icon} className="theme-toggle__moon">
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
      <svg {...icon} className="theme-toggle__sun">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    </button>
  );
}

export interface StylesProps {
  head: PageHead;
  css: string;
  stylesheetHref?: string;
}

/**
 * The font links (`head.fontsHref` for the preview, `head.hostedFonts` for the
 * served site; both are empty for the export) and the site stylesheet. Alone, so a host that owns `<html>`
 * (the Next app's dev site) can put exactly these in its head.
 */
export function PageStyles({ head, css, stylesheetHref }: StylesProps) {
  return (
    <>
      {head.hostedFonts.map((href) => (
        <link key={href} rel="stylesheet" href={href} />
      ))}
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
  /**
   * The theme the page is shown in, written as `data-theme` on `<html>`, as
   * `THEME_SCRIPT` would (P3.20a: the editor preview runs no script). Leave it
   * out for a real page: the visitor's choice decides.
   */
  theme?: "light" | "dark";
}

/** The full page: `<html>` with its head and body. Add `<!DOCTYPE html>` in front when writing it out. */
export function PageDocument({
  plan,
  css,
  stylesheetHref,
  theme,
}: DocumentProps) {
  const { head } = plan;
  return (
    <html lang={head.lang} data-theme={theme}>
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
        {head.canonical ? <link rel="canonical" href={head.canonical} /> : null}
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
        {/* Our own constant, plain ES5 with no closing script tag (a test pins it). */}
        {head.themeSwitch ? (
          <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        ) : null}
        {plan.groups ? (
          <script dangerouslySetInnerHTML={{ __html: ONE_PAGE_SCRIPT }} />
        ) : null}
        <PageStyles head={head} css={css} stylesheetHref={stylesheetHref} />
      </head>
      <body>
        <PageBody plan={plan} />
      </body>
    </html>
  );
}
