import { z } from "zod";
import {
  DEFAULT_TEMPLATE,
  orderSections,
  type PageOption,
  type SiteTemplate,
} from "@/spec";
import { languageTagSchema } from "@/spec/primitives";
// Types only (P7.1 decision 2): nothing of the scraper runs here.
import type {
  ExtractedBlock,
  ExtractedPage,
  ScrapedImage,
  SiteExtract,
} from "@/scrape";
import type { ContactDetails } from "./apply";
import {
  faqAndCtaShapes,
  plainText,
  seoSchema,
  TEXT_LIMITS,
  type ContentPlan,
  type GeneratedContent,
  type PlannedPage,
  type Slot,
} from "./content";

/**
 * A scraped site to the slots the AI writes (P7.3). Which pages and sections
 * the new site has, what source text each slot is written from, and the
 * contact details, are decided here in code from the extraction (P7.2), so the
 * model writes text for fixed slots only and cannot invent a page, a link or
 * a contact detail. Pure: no AI, no network.
 */

/** What is sent for one slot at most, so a large site stays a small request. */
export const SCRAPE_LIMITS = {
  blocksPerSlot: 6,
  paragraphsPerBlock: 6,
  paragraphChars: 500,
  slotChars: 3000,
  serviceItems: 8,
} as const;

/** A block of source text as it is sent: a heading and its paragraphs, contact details replaced. */
export interface SourceBlock {
  heading: string;
  paragraphs: string[];
}

/** A page read from the source and the slots its text fed (P7.6: the redirects). */
export interface SourcePageUse {
  /** The address it was read from, after the old site's redirects. */
  url: string;
  /** In the order found; empty when the page was not used. */
  slots: Slot[];
}

export interface ScrapePlan extends ContentPlan {
  /** Every page read, in crawl order (the first is the home page). Not sent to the AI. */
  sourcePages: SourcePageUse[];
  /** The source text each slot is written from (what the prompt sends). */
  sources: Partial<Record<Slot, SourceBlock[]>>;
  /** The picture addresses of each slot's source, kept for P7.4 (no media is added here). */
  pictures: Partial<Record<Slot, ScrapedImage[]>>;
  /** The site's logo, kept for P7.4. */
  logo: ScrapedImage | null;
  /** From the source only; the contact section shows these. */
  contact: ContactDetails;
  /** `<html lang>` of the home page when it is a valid tag, else `en`. */
  language: string;
  /** The home page's title and description, sent as context. */
  site: { title: string; description: string };
  /** The home page's description, shortened: the SEO description when there is one. */
  seoDescription?: string;
  /** The most service items the answer may have (counted from the source text sent). */
  servicesMax: number;
}

/**
 * Why a scraped site cannot be mapped: no text to write from, or (P7.7) a
 * source address that cannot be stored (`normaliseSourceUrl`).
 */
export type ScrapeMappingErrorCode = "no_text" | "invalid_url";

export class ScrapeMappingError extends Error {
  readonly code: ScrapeMappingErrorCode;

  constructor(code: ScrapeMappingErrorCode, message: string) {
    super(message);
    this.name = "ScrapeMappingError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// What a page or a block is about
// ---------------------------------------------------------------------------

/** The slots a page or a block can feed by what it is about. */
type Kind = "about" | "services" | "contact";

/** Words that say what a page (by its address) or a block (by its heading) is about. */
const KIND_WORDS: readonly [Kind, RegExp][] = [
  [
    "contact",
    /\b(contact|get in touch|find us|visit|location|locations|opening hours)\b/i,
  ],
  [
    "services",
    /\b(services?|what we do|what we offer|offer|offers|menu|products?|treatments?|solutions)\b/i,
  ],
  ["about", /\b(about|our story|story|who we are|history|team|meet us)\b/i],
];

const kindOf = (text: string): Kind | undefined =>
  KIND_WORDS.find(([, words]) => words.test(text))?.[0];

/** A page's kind from the last part of its address, else from its first heading. */
function pageKind(page: ExtractedPage): Kind | undefined {
  const path = new URL(page.url).pathname.replace(/\/+$/, "");
  const last = path.slice(path.lastIndexOf("/") + 1).replace(/[-_.]+/g, " ");
  return (last && kindOf(last)) || kindOf(page.blocks[0]?.heading ?? "");
}

const hasText = (block: ExtractedBlock) =>
  block.heading !== "" || block.paragraphs.length > 0;

// ---------------------------------------------------------------------------
// What is sent: contact details replaced, sizes capped
// ---------------------------------------------------------------------------

const EMAIL_IN_TEXT = /[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[a-z]{2,}/gi;
/** Nine digits or more, with spaces and + ( ) - . between: a phone number, not a year range. */
const PHONE_IN_TEXT = /\+?\(?\d[\d ().-]{7,}\d/g;

function redactor(addresses: readonly string[]) {
  const oneLine = addresses
    .map((a) => a.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return (text: string) => {
    let out = text;
    for (const address of oneLine) out = out.split(address).join("[address]");
    return out
      .replace(EMAIL_IN_TEXT, "[email]")
      .replace(PHONE_IN_TEXT, (match) =>
        match.replace(/\D/g, "").length >= 9 ? "[phone]" : match,
      );
  };
}

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const part = text.slice(0, max - 1);
  const space = part.lastIndexOf(" ");
  return `${(space > max / 2 ? part.slice(0, space) : part).trimEnd()}…`;
}

/** The blocks as sent: replaced, capped per paragraph, block and slot. */
function toSource(
  blocks: readonly ExtractedBlock[],
  redact: (text: string) => string,
): SourceBlock[] {
  const out: SourceBlock[] = [];
  let budget = SCRAPE_LIMITS.slotChars;
  for (const block of blocks.slice(0, SCRAPE_LIMITS.blocksPerSlot)) {
    const heading = cut(redact(block.heading), TEXT_LIMITS.heading * 2);
    if (heading.length > budget) break;
    budget -= heading.length;
    const paragraphs: string[] = [];
    for (const paragraph of block.paragraphs.slice(
      0,
      SCRAPE_LIMITS.paragraphsPerBlock,
    )) {
      const text = cut(redact(paragraph), SCRAPE_LIMITS.paragraphChars);
      if (text.length > budget) break;
      budget -= text.length;
      paragraphs.push(text);
    }
    out.push({ heading, paragraphs });
  }
  return out;
}

function picturesOf(blocks: readonly ExtractedBlock[]): ScrapedImage[] {
  const seen = new Set<string>();
  const out: ScrapedImage[] = [];
  for (const image of blocks.flatMap((block) => block.images)) {
    if (seen.has(image.src)) continue;
    seen.add(image.src);
    out.push({ ...image });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

/**
 * The plan for a scraped site:
 *
 * - The first page is the home page. Another page is about, services or
 *   contact by its address (`/about-us`, `/menu`, `/contact`) or else its
 *   first heading; all its blocks feed that slot. On the home page and on any
 *   other page, a block feeds a slot when its heading says so ("Our story",
 *   "What we offer", "Visit us").
 * - The hero is written from the home page's first `h1` block (else its first
 *   block that feeds no slot). The about is written from the about material;
 *   when there is none, from the home page's other blocks, and from the hero's
 *   block itself when that has more than one paragraph (a page with no
 *   headings).
 * - Services exist when some source text is about them. Contact exists only
 *   when the source gives an email, phone or address (`mailto:`, `tel:`,
 *   `<address>`), and those are what it shows.
 * - A slot gets its own page when the source had a page for it, else it goes
 *   on the home page; the slots of each page are put in the template's order.
 *
 * Throws `ScrapeMappingError("no_text")` when there is no text to write from.
 */
export function planScrapedSite(
  site: SiteExtract,
  template: SiteTemplate = DEFAULT_TEMPLATE,
): ScrapePlan {
  const [home, ...others] = site.pages;
  const warnings: string[] = [];
  const material: Record<Kind, ExtractedBlock[]> = {
    about: [],
    services: [],
    contact: [],
  };
  const hadPage = new Set<Kind>();
  const homeRest: ExtractedBlock[] = [];
  const sourcePages: SourcePageUse[] = [];
  /** The slots a page's blocks fed, once each, in order. */
  const fed = (url: string, slots: Slot[]) =>
    sourcePages.push({ url, slots: [...new Set(slots)] });

  if (home) {
    const kinds: Slot[] = ["hero"];
    for (const block of home.blocks.filter(hasText)) {
      const kind = kindOf(block.heading);
      if (kind) {
        material[kind].push(block);
        kinds.push(kind);
      } else homeRest.push(block);
    }
    fed(home.url, kinds);
  }
  for (const page of others) {
    const blocks = page.blocks.filter(hasText);
    const kind = pageKind(page);
    if (kind) {
      hadPage.add(kind);
      material[kind].push(...blocks);
      fed(page.url, [kind]);
      continue;
    }
    const kinds: Slot[] = [];
    const used = blocks.filter((block) => {
      const blockKind = kindOf(block.heading);
      if (blockKind) {
        material[blockKind].push(block);
        kinds.push(blockKind);
      }
      return blockKind !== undefined;
    });
    fed(page.url, kinds);
    if (used.length === 0) {
      warnings.push(
        `Not used: ${page.url} (no part of the new site matches it).`,
      );
    }
  }

  // The hero's block.
  const heroBlock =
    homeRest.find((block) => block.level === 1) ??
    homeRest[0] ??
    home?.blocks.find(hasText);
  const description = home?.description ?? "";
  if (!heroBlock && !description) {
    throw new ScrapeMappingError(
      "no_text",
      "The site has no text to write from.",
    );
  }
  if (material.about.length === 0) {
    material.about = homeRest.filter((block) => block !== heroBlock);
    if (material.about.length === 0 && heroBlock) {
      if (heroBlock.paragraphs.length > 1) material.about = [heroBlock];
    }
    if (material.about.length > 0) sourcePages[0]?.slots.push("about");
  }

  // Contact details: from the source only, the first of each kind.
  const pages = site.pages;
  const allContact = {
    emails: pages.flatMap((p) => p.contact.emails),
    phones: pages.flatMap((p) => p.contact.phones),
    addresses: pages.flatMap((p) => p.contact.addresses),
  };
  const contact: ContactDetails = {
    ...(allContact.emails[0] ? { email: allContact.emails[0] } : {}),
    ...(allContact.phones[0] ? { phone: allContact.phones[0] } : {}),
    ...(allContact.addresses[0] ? { address: allContact.addresses[0] } : {}),
  };
  const hasContact = Object.keys(contact).length > 0;
  if (!hasContact) {
    warnings.push(
      "The site gives no email, phone or address, so it has no contact section.",
    );
  }

  const redact = redactor(allContact.addresses);
  const sources: ScrapePlan["sources"] = {
    hero: heroBlock ? toSource([heroBlock], redact) : [],
  };
  const pictures: ScrapePlan["pictures"] = {};
  const heroPictures = heroBlock ? picturesOf([heroBlock]) : [];
  if (heroPictures.length) pictures.hero = heroPictures;

  const slots: Kind[] = [];
  for (const kind of ["about", "services", "contact"] as const) {
    if (kind === "contact" ? !hasContact : material[kind].length === 0) {
      continue;
    }
    slots.push(kind);
    sources[kind] = toSource(material[kind], redact);
    // The hero's pictures are not offered twice.
    const own = picturesOf(material[kind]).filter(
      (image) => !heroPictures.some((hero) => hero.src === image.src),
    );
    if (own.length) pictures[kind] = own;
  }

  const homePage: PlannedPage = {
    pageId: "page_home",
    slug: "",
    slots: ["hero"],
  };
  const planned: PlannedPage[] = [homePage];
  for (const kind of slots) {
    if (hadPage.has(kind)) {
      planned.push({ pageId: `page_${kind}`, slug: kind, slots: [kind] });
    } else {
      homePage.slots.push(kind);
    }
  }
  for (const page of planned) {
    const kind: PageOption =
      page.slug === "" ? "home" : (page.slug as PageOption);
    page.slots = orderSections(template, kind, page.slots);
  }

  const contactPage = planned.find((page) => page.slots.includes("contact"));
  const heroButton = !contactPage
    ? null
    : contactPage === homePage
      ? ({ kind: "anchor" } as const)
      : ({ kind: "page", pageId: contactPage.pageId } as const);

  const serviceTexts = (sources.services ?? []).reduce(
    (count, block) => count + block.paragraphs.length,
    0,
  );
  const lang = home?.language ?? "";
  const seoDescription = description
    ? cut(redact(description), TEXT_LIMITS.seoDescription)
    : undefined;

  return {
    template,
    pages: planned,
    slots: planned.flatMap((page) => page.slots),
    heroButton,
    warnings,
    writeSeo: seoDescription === undefined,
    sourcePages,
    sources,
    pictures,
    logo: site.logo ? { ...site.logo } : null,
    contact,
    language: languageTagSchema.safeParse(lang).success ? lang : "en",
    site: {
      title: redact(home?.title ?? ""),
      description: seoDescription ?? "",
    },
    ...(seoDescription ? { seoDescription } : {}),
    servicesMax: Math.min(
      SCRAPE_LIMITS.serviceItems,
      Math.max(1, serviceTexts),
    ),
  };
}

// ---------------------------------------------------------------------------
// The shape of the answer
// ---------------------------------------------------------------------------

export type ScrapedContent = Omit<GeneratedContent, "services"> & {
  /** The business's name as the site gives it. */
  siteName: string;
  services?: {
    heading: string;
    intro: string;
    items: { title: string; description: string }[];
  };
};

export type ScrapedContentSchema = z.ZodType<ScrapedContent> & {
  shape: Record<string, z.ZodType>;
};

/**
 * The schema of the answer for a plan: `siteName`, one key per planned slot,
 * and `seo` only when the source had no description. Plain text only (no
 * HTML), length limits (`TEXT_LIMITS`), strict objects: a slot or a field that
 * was not asked for (a phone number, a link) is refused and sent back.
 */
export function scrapedContentSchema(plan: ScrapePlan): ScrapedContentSchema {
  const max = plan.servicesMax;
  const shapes = {
    hero: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      subheading: plainText(TEXT_LIMITS.subheading),
      ...(plan.heroButton
        ? { buttonLabel: plainText(TEXT_LIMITS.buttonLabel) }
        : {}),
    }),
    about: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      body: plainText(TEXT_LIMITS.paragraph),
    }),
    services: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      intro: plainText(TEXT_LIMITS.intro),
      items: z
        .array(
          z.strictObject({
            title: plainText(TEXT_LIMITS.itemTitle),
            description: plainText(TEXT_LIMITS.itemDescription),
          }),
        )
        .min(1)
        .max(
          max,
          `Write at most ${max} service item${max === 1 ? "" : "s"}, only ones the source names`,
        ),
    }),
    contact: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      intro: plainText(TEXT_LIMITS.intro),
    }),
    ...faqAndCtaShapes,
  } as const;
  const wanted = Object.fromEntries(
    plan.slots.map((slot) => [slot, shapes[slot]]),
  );
  // The keys depend on the plan, so TypeScript cannot see them: the type is
  // declared (`ScrapedContent`) and the tests check that they agree.
  return z.strictObject({
    siteName: plainText(TEXT_LIMITS.heading),
    ...(plan.writeSeo ? { seo: seoSchema } : {}),
    ...wanted,
  }) as unknown as ScrapedContentSchema;
}
