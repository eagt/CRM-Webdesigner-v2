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
import { SLOTS, type Slot } from "./content";
import {
  KIND_PAGE_TITLES,
  ScrapeMappingError,
  type ScrapedContent,
  type ScrapedPageContent,
  type ScrapePlan,
  type ScrapeSlot,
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

/** The `galleries[]` entry a URL import fills with the source's gallery pictures (P8.6c). */
export const IMPORTED_GALLERY_ID = "imported-gallery";

/** What a warning calls a section the model found nothing for. */
const LEFT_OUT_NAMES: Record<string, string> = {
  features: "features",
  faq: "questions",
  testimonials: "testimonials",
  team: "team",
  pricing: "prices",
  custom: "custom",
};

/**
 * A slot written by the questionnaire's rules. Testimonials are not: there the
 * questionnaire's AI writes a heading and the person's reviews are the items
 * (P3.25a), while the URL path copies items from the source.
 */
type SharedSlot = Exclude<Slot, "testimonials">;
const isQuestionnaireSlot = (slot: ScrapeSlot): slot is SharedSlot =>
  slot !== "testimonials" && (SLOTS as readonly string[]).includes(slot);

/**
 * The section of a slot only the URL path writes (P8.6b), or `"empty"` when
 * the model gave an empty list (the source had none), or `undefined` when the
 * slot was not written. Ids, types, variants and anchors from code; no media,
 * buttons or links (the source's are not carried over). Not parsed here.
 */
function scrapedOnlySection(
  slug: string,
  slot: Exclude<ScrapeSlot, SharedSlot>,
  content: ScrapedContent,
  plan: ScrapePlan,
): Record<string, unknown> | "empty" | undefined {
  const { variants } = plan.template;
  const base = {
    id: sectionIdOf(slug, slot),
    type: slot,
    media: [],
    visible: true,
    anchorId: slot,
  };
  switch (slot) {
    case "features": {
      const written = content.features;
      if (!written) return undefined;
      if (written.items.length === 0) return "empty";
      return {
        ...base,
        variant: variants.features,
        content: { heading: written.heading, items: written.items },
      };
    }
    case "testimonials": {
      const written = content.testimonials;
      if (!written) return undefined;
      if (written.items.length === 0) return "empty";
      return {
        ...base,
        variant: variants.testimonials,
        content: { heading: written.heading, items: written.items },
      };
    }
    case "team": {
      const written = content.team;
      if (!written) return undefined;
      if (written.members.length === 0) return "empty";
      return {
        ...base,
        variant: variants.team,
        content: { heading: written.heading, members: written.members },
      };
    }
    case "pricing": {
      const written = content.pricing;
      if (!written) return undefined;
      if (written.plans.length === 0) return "empty";
      return {
        ...base,
        variant: variants.pricing,
        content: { heading: written.heading, plans: written.plans },
      };
    }
    case "gallery": {
      // The pictures arrive with the picture import (P7.4); until then the
      // gallery is empty, and an import that stores none removes it.
      const written = content.gallery;
      if (!written) return undefined;
      return {
        ...base,
        variant: variants.gallery,
        content: { heading: written.heading, galleryId: IMPORTED_GALLERY_ID },
      };
    }
    case "custom": {
      const written = content.custom;
      if (!written) return undefined;
      if (written.blocks.length === 0) return "empty";
      return {
        ...base,
        variant: "default",
        content: {
          blocks: written.blocks.flatMap((block) => [
            ...(block.heading
              ? [{ kind: "heading", heading: block.heading }]
              : []),
            { kind: "text", body: block.body },
          ]),
        },
      };
    }
  }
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
  const warnings = [...plan.warnings];
  const leftOut = (slot: ScrapeSlot) => {
    warnings.push(
      `The old site had nothing for the ${LEFT_OUT_NAMES[slot] ?? slot} section, so the new site has none.`,
    );
    return undefined;
  };
  const built = plan.pages.map((page) => {
    // Ids from the page's key: `home`, the kind, or the page of its own's
    // address with `_` for `/` (P8.7), so they stay valid and unique.
    const key = page.pageId.replace(/^page_/, "");
    const title = page.own
      ? page.own.title
      : (KIND_PAGE_TITLES[page.slug === "" ? "" : page.slots[0]!] ?? key);
    // A page of its own's text is under `pages.<id>` (P8.7).
    const written: ScrapedContent = page.own
      ? ({
          siteName: name,
          ...(content.pages?.[page.pageId] ?? {}),
        } as ScrapedPageContent as ScrapedContent)
      : content;
    const leftOutHere = (slot: ScrapeSlot) => {
      if (!page.own) return leftOut(slot);
      warnings.push(
        `The old site had nothing for the ${LEFT_OUT_NAMES[slot] ?? slot} section of the page "${title}", so the new site has none.`,
      );
      return undefined;
    };
    const sections = page.slots
      .map((slot) => {
        let section: Record<string, unknown> | undefined;
        if (!isQuestionnaireSlot(slot)) {
          const made = scrapedOnlySection(key, slot, written, plan);
          section = made === "empty" ? leftOutHere(slot) : made;
        } else if (slot === "faq" && written.faq?.items.length === 0) {
          section = leftOutHere(slot);
        } else {
          section = slotSection(key, slot, written, plan, plan.contact);
        }
        const images = page.own
          ? page.own.pictures[slot as keyof typeof page.own.pictures]
          : plan.pictures[slot];
        if (section && images?.length) {
          pictures.push({
            sectionId: sectionIdOf(key, slot),
            images: images.map((image) => ({ ...image })),
          });
        }
        return section;
      })
      .filter((s): s is Record<string, unknown> => s !== undefined);
    return {
      id: page.pageId,
      slug: page.slug,
      title,
      sections: [
        ...sections,
        {
          id: sectionIdOf(key, "footer"),
          type: "footer",
          variant: variants.footer,
          content: { copyright: `© ${year} ${name}` },
          media: [],
          visible: true,
        },
      ],
    };
  });
  // A page left with nothing but its footer (every list came back empty) is
  // left out, with its header link; its old address goes home (P8.7).
  const pages = built.filter(
    (page) => page.slug === "" || page.sections.length > 1,
  );
  for (const page of built) {
    if (pages.includes(page)) continue;
    warnings.push(
      `The old site had nothing for the page "${page.title}", so the new site has none.`,
    );
  }
  const keptIds = new Set(pages.map((page) => page.id));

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
    galleries: pages.some((page) =>
      page.sections.some((section) => section.type === "gallery"),
    )
      ? [{ id: IMPORTED_GALLERY_ID, items: [] }]
      : [],
    blog: { posts: [], settings: { postsPerPage: 10, categories: [] } },
    navigation: {
      header: pages.map((page) => ({
        label: page.title,
        target: { kind: "page", pageId: page.id },
      })),
      footer: [],
    },
    forms: [],
    redirects: scrapedRedirects({
      ...plan,
      pages: plan.pages.filter((page) => keptIds.has(page.pageId)),
    }),
  });
  return {
    spec,
    warnings,
    pictures,
    logo: plan.logo ? { ...plan.logo } : null,
  };
}
