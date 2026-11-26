import {
  googleFontsCssUrl,
  uncuratedGoogleFonts,
  type Page,
  type SiteSpec,
} from "@/spec";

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
  /** Social preview image: an image of the media library, or none. */
  ogImage: { url: string; alt: string } | null;
  /** The site's favicon (an image of the media library), or none. */
  favicon: string | null;
  /**
   * The Google Fonts CSS address for the live site and the preview; `null`
   * for the export form (`fonts: "none"`), when no font is a Google font, or
   * when a family is not in the curated list (see `uncuratedFonts`).
   */
  fontsHref: string | null;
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
   * (P9.10) and makes no request to Google.
   */
  fonts?: "google" | "none";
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
 */
function socialUrl(spec: SiteSpec, url: string): string {
  return url.startsWith("/") && spec.meta.domain
    ? `https://${spec.meta.domain}${url}`
    : url;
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

  const googleFonts = (options.fonts ?? "google") === "google";
  const uncurated = googleFonts
    ? uncuratedGoogleFonts(spec.design.tokens.fonts)
    : [];
  // `googleFontsCssUrl` throws on an unlisted family, so check first.
  const fontsHref =
    googleFonts && uncurated.length === 0
      ? googleFontsCssUrl(spec.design.tokens.fonts)
      : null;

  return {
    lang: spec.meta.language,
    title: applyTitleTemplate(
      spec.meta.seo.titleTemplate,
      seo?.title ?? page.title,
    ),
    description: seo?.description ?? spec.meta.seo.description,
    noIndex: seo?.noIndex ?? false,
    siteName: spec.meta.name,
    ogImage:
      ogUrl === null
        ? null
        : {
            url: socialUrl(spec, ogUrl),
            alt: ogItem?.kind === "image" ? ogItem.alt : "",
          },
    favicon: imageUrl(spec, spec.meta.favicon),
    fontsHref,
    uncuratedFonts: uncurated,
  };
}
