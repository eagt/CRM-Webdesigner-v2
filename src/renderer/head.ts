import {
  googleFontsCssUrl,
  isCuratedFamily,
  uncuratedGoogleFonts,
  type Page,
  type SiteSpec,
  type HeaderStyle,
} from "@/spec";

/** Where the served site's font stylesheets and files are (X.33): `/site-fonts/<family>.css`. */
export const LIVE_FONTS_BASE = "/site-fonts";

/**
 * Everything in a page's `<head>` that comes from the spec (P2.8), as plain
 * data, so a test, the editor or the export can read it without rendering.
 */
export interface PageHead {
  /** BCP 47 tag from `meta.language`, for `<html lang>`. */
  lang: string;
  /** The title with `seo.titleTemplate` applied. */
  title: string;
  description: string;
  /** Page-level `seo.noIndex`. */
  noIndex: boolean;
  siteName: string;
  /**
   * The page's own absolute address (P11.4), or `null` when the site has
   * neither a domain nor a `siteUrl`.
   */
  canonical: string | null;
  /** Social preview image: an image of the media library, or none. */
  ogImage: { url: string; alt: string } | null;
  /** The site's favicon (an image of the media library), or none. */
  favicon: string | null;
  /**
   * The site has a dark palette next to the light one (P3.13): the page shows
   * the theme switch and carries `THEME_SCRIPT`.
   */
  themeSwitch: boolean;
  /** The header stays at the top while the page scrolls (`meta.stickyHeader`). */
  stickyHeader: boolean;
  /** The header's own look (`design.navbar`, X.14), or none. */
  headerStyle: HeaderStyle | null;
  /** The logo shown in the header (an image of the media library), or none (P3.14). */
  logo: {
    url: string;
    width: number;
    height: number;
    /** Lower-case hex behind the picture (`meta.logoStyle`, P3.19). */
    backgroundColor?: string;
    size?: "sm" | "md" | "lg";
  } | null;
  /**
   * The logo for the dark theme (`meta.darkLogo`, P3.21), or none. Only on a
   * site with a dark theme: the header writes it next to `logo` and the
   * stylesheet shows one of the two per theme. It takes the logo's size, not
   * its background colour.
   */
  darkLogo: { url: string; width: number; height: number } | null;
  /**
   * The Google Fonts CSS address for the live site and the preview; `null`
   * for the export form (`fonts: "none"`), when no font is a Google font, or
   * when a family is not in the curated list (see `uncuratedFonts`).
   */
  fontsHref: string | null;
  /**
   * `fonts: "self"` (the served site, X.33): one same-origin stylesheet address
   * per curated Google family the page uses, so the visitor's browser never
   * calls Google. Empty in every other form.
   */
  hostedFonts: string[];
  /**
   * Google families the curated list does not know. No address is built for
   * them (the stack falls back to a system font), so the editor can tell the
   * user. Empty when `fonts` is `none`.
   */
  uncuratedFonts: string[];
}

export interface HeadOptions {
  /**
   * `google` (default): the live site and the preview load fonts from the
   * Google CSS address. `none`: the export, which self-hosts the fonts
   * (P9.10) and makes no request to Google. `self`: the served site (X.33):
   * stylesheets on our own address, which our server fills from Google.
   */
  fonts?: "google" | "none" | "self";
  /**
   * The address the site is served at, no trailing slash (the live site,
   * P11.4: `https://app.example/live/<id>`, later a verified domain). It wins
   * over `meta.domain`: the canonical address and the social image are written
   * under it, and a page's address has no trailing slash.
   */
  siteUrl?: string;
}

/** `seo.titleTemplate` with `%s` replaced by the page title (no `%s`: used as is). */
export function applyTitleTemplate(template: string, title: string): string {
  return template.split("%s").join(title);
}

function imageUrl(spec: SiteSpec, id: string | undefined): string | null {
  const item =
    id === undefined ? undefined : spec.mediaLibrary.find((m) => m.id === id);
  return item?.kind === "image" ? item.url : null;
}

/**
 * Where an image address starts with `/` and the site has a custom domain,
 * social crawlers need the full address; without a domain the stored value is
 * kept (P11.4 writes the final absolute address when a site is published).
 * An address relative to the page (the export's copied file, P9.2) is resolved
 * from the page's own address on the domain.
 */
function socialUrl(
  spec: SiteSpec,
  page: Page,
  url: string,
  siteUrl?: string,
): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  if (siteUrl && url.startsWith("/")) return `${new URL(siteUrl).origin}${url}`;
  const domain = spec.meta.domain;
  if (!domain) return url;
  if (url.startsWith("/")) return `https://${domain}${url}`;
  const pageUrl = `https://${domain}/${page.slug === "" ? "" : `${page.slug}/`}`;
  return new URL(url, pageUrl).href;
}

function logoOf(spec: SiteSpec): PageHead["logo"] {
  const item =
    spec.meta.logo === undefined
      ? undefined
      : spec.mediaLibrary.find((m) => m.id === spec.meta.logo);
  if (item?.kind !== "image") return null;
  const style = spec.meta.logoStyle;
  return {
    url: item.url,
    width: item.width,
    height: item.height,
    ...(style?.backgroundColor
      ? { backgroundColor: style.backgroundColor.toLowerCase() }
      : {}),
    ...(style?.size ? { size: style.size } : {}),
  };
}

function darkLogoOf(spec: SiteSpec): PageHead["darkLogo"] {
  if (spec.design.tokens.darkColors === undefined) return null;
  const item =
    spec.meta.darkLogo === undefined
      ? undefined
      : spec.mediaLibrary.find((m) => m.id === spec.meta.darkLogo);
  if (item?.kind !== "image") return null;
  return { url: item.url, width: item.width, height: item.height };
}

/** The page's absolute address, or `null` when the site has no address. */
function canonicalOf(
  spec: SiteSpec,
  page: Page,
  siteUrl?: string,
): string | null {
  if (siteUrl) return page.slug === "" ? siteUrl : `${siteUrl}/${page.slug}`;
  const domain = spec.meta.domain;
  if (!domain) return null;
  return `https://${domain}/${page.slug === "" ? "" : `${page.slug}/`}`;
}

export function pageHead(
  spec: SiteSpec,
  page: Page,
  options: HeadOptions = {},
): PageHead {
  const seo = page.seo;
  const ogId = seo?.ogImage ?? spec.meta.seo.ogImage;
  const ogUrl = imageUrl(spec, ogId);
  const ogItem = spec.mediaLibrary.find((m) => m.id === ogId);

  const mode = options.fonts ?? "google";
  const googleFonts = mode === "google";
  // The fonts single sections of this page choose (P3.16), and the header's
  // (X.14), load with the site's.
  const headerFont = spec.design.navbar?.font;
  const ownFonts = page.sections.flatMap((section) =>
    [
      section.style?.headingFont,
      section.style?.bodyFont,
      ...Object.values(section.textStyles ?? {}).flatMap((runs) =>
        runs.map((run) => run.font),
      ),
    ].filter((font): font is NonNullable<typeof font> => font !== undefined),
  );
  const sectionFonts = headerFont ? [...ownFonts, headerFont] : ownFonts;
  const uncurated =
    mode === "none"
      ? []
      : uncuratedGoogleFonts(spec.design.tokens.fonts, sectionFonts);
  const hostedFonts: string[] = [];
  if (mode === "self") {
    for (const slot of [
      spec.design.tokens.fonts.heading,
      spec.design.tokens.fonts.body,
      ...sectionFonts,
    ]) {
      if (slot.source !== "google" || !isCuratedFamily(slot.family)) continue;
      const href = `${LIVE_FONTS_BASE}/${slot.family.toLowerCase().replace(/ /g, "-")}.css`;
      if (!hostedFonts.includes(href)) hostedFonts.push(href);
    }
  }
  // `googleFontsCssUrl` throws on an unlisted family, so check first.
  const fontsHref =
    googleFonts && uncurated.length === 0
      ? googleFontsCssUrl(spec.design.tokens.fonts, sectionFonts)
      : null;

  return {
    lang: spec.meta.language,
    title: applyTitleTemplate(
      spec.meta.seo.titleTemplate,
      seo?.title ?? page.title,
    ),
    description: seo?.description ?? spec.meta.seo.description,
    noIndex: seo?.noIndex ?? false,
    canonical: canonicalOf(spec, page, options.siteUrl),
    siteName: spec.meta.name,
    ogImage:
      ogUrl === null
        ? null
        : {
            url: socialUrl(spec, page, ogUrl, options.siteUrl),
            alt: ogItem?.kind === "image" ? ogItem.alt : "",
          },
    favicon: imageUrl(spec, spec.meta.favicon),
    themeSwitch: spec.design.tokens.darkColors !== undefined,
    stickyHeader: spec.meta.stickyHeader === true,
    headerStyle: spec.design.navbar ?? null,
    logo: logoOf(spec),
    darkLogo: darkLogoOf(spec),
    fontsHref,
    hostedFonts,
    uncuratedFonts: uncurated,
  };
}
