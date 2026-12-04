import {
  CURRENT_SCHEMA_VERSION,
  normaliseSourceUrl,
  siteSpecSchema,
  templateTokens,
  type DesignTokens,
  type SiteSpec,
} from "@/spec";
import type { ScrapedImage } from "@/scrape";
import { sectionIdOf, slotSection } from "./apply";
import {
  ScrapeMappingError,
  type ScrapedContent,
  type ScrapePlan,
} from "./scrape-plan";
import { scrapedRedirects } from "./scrape-redirects";

/**
 * Puts the AI's text for a scraped site into a new spec (P7.3). Pure: no API,
 * no clock (the caller passes the time).
 *
 * Everything that is not prose comes from code, the template or the source:
 * the pages, section ids, types and variants (the plan's template's), the
 * order (the plan's, which follows the template), the hero button target, the
 * contact details (scraped, never written by the model), the SEO description
 * when the source had one, the copyright line, and the redirects from the old
 * site's addresses (P7.6, `scrapedRedirects`). No media is added: the
 * picture addresses are returned for P7.4, which imports them. The result is
 * parsed with `siteSpecSchema`, so a mistake throws instead of reaching the
 * database.
 */

/** The title of each page a scraped site can have (FAQ and CTA are never a page). */
const PAGE_TITLES: Record<"" | "about" | "services" | "contact", string> = {
  "": "Home",
  about: "About",
  services: "Services",
  contact: "Contact",
};

export interface ScrapeApplyOptions {
  /**
   * The address the person asked to import (`source.sourceUrl`), tidied by
   * `storedSourceUrl` (P7.7).
   */
  sourceUrl: string;
  /** An id that passes the spec's id rule; the repository replaces it. */
  siteId: string;
  /** ISO date-time. */
  now: string;
  /** The user id of the author. */
  updatedBy: string;
  /**
   * The design tokens, when the person confirmed colours and fonts (P7.5,
   * `scrapedStyleTokens`). Default: the plan's template's tokens.
   */
  tokens?: DesignTokens;
}

/**
 * The address kept in `source.sourceUrl` for importing the site again (P7.7):
 * `normaliseSourceUrl` of the address the person gave, or
 * `ScrapeMappingError("invalid_url")` when it cannot be stored (not http(s),
 * or it holds a login).
 */
export function storedSourceUrl(raw: string): string {
  const url = normaliseSourceUrl(raw);
  if (!url) {
    throw new ScrapeMappingError(
      "invalid_url",
      "The source address is not an http(s) address that can be stored.",
    );
  }
  return url;
}

/** The pictures of a section's source, for P7.4 to import. */
export interface SectionPictures {
  sectionId: string;
  images: ScrapedImage[];
}

export function applyScrapedContent(
  generated: { content: ScrapedContent; plan: ScrapePlan },
  options: ScrapeApplyOptions,
): {
  spec: SiteSpec;
  warnings: string[];
  pictures: SectionPictures[];
  logo: ScrapedImage | null;
} {
  const { content, plan } = generated;
  const sourceUrl = storedSourceUrl(options.sourceUrl);
  const name = content.siteName;
  const year = new Date(options.now).getUTCFullYear();
  const { variants } = plan.template;

  const pictures: SectionPictures[] = [];
  const pages = plan.pages.map((page) => {
    const sections = page.slots
      .map((slot) => {
        const section = slotSection(
          page.slug,
          slot,
          content,
          plan,
          plan.contact,
        );
        const images = plan.pictures[slot];
        if (section && images?.length) {
          pictures.push({
            sectionId: sectionIdOf(page.slug, slot),
            images: images.map((image) => ({ ...image })),
          });
        }
        return section;
      })
      .filter((s): s is Record<string, unknown> => s !== undefined);
    return {
      id: page.pageId,
      slug: page.slug,
      title: PAGE_TITLES[page.slug as keyof typeof PAGE_TITLES],
      sections: [
        ...sections,
        {
          id: sectionIdOf(page.slug, "footer"),
          type: "footer",
          variant: variants.footer,
          content: { copyright: `© ${year} ${name}` },
          media: [],
          visible: true,
        },
      ],
    };
  });

  const description = plan.seoDescription ?? content.seo?.description;
  const spec = siteSpecSchema.parse({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    meta: {
      id: options.siteId,
      name,
      language: plan.language,
      status: "draft",
      layout: "single",
      seo: {
        titleTemplate: `%s | ${name}`,
        ...(description ? { description } : {}),
      },
      version: 1,
      updatedAt: options.now,
      updatedBy: options.updatedBy,
    },
    source: { origin: "url", sourceUrl },
    design: {
      template: plan.template.id,
      tokens: options.tokens ?? templateTokens(plan.template),
    },
    pages,
    mediaLibrary: [],
    galleries: [],
    blog: { posts: [], settings: { postsPerPage: 10, categories: [] } },
    navigation: {
      header: pages.map((page) => ({
        label: page.title,
        target: { kind: "page", pageId: page.id },
      })),
      footer: [],
    },
    forms: [],
    redirects: scrapedRedirects(plan),
  });
  return {
    spec,
    warnings: [...plan.warnings],
    pictures,
    logo: plan.logo ? { ...plan.logo } : null,
  };
}
