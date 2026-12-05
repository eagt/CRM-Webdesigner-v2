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
} from "./content";

/**
 * A scraped site to the slots the AI writes (P7.3). Which pages and sections
 * the new site has, what source text each slot is written from, and the
 * contact details, are decided here in code from the extraction (P7.2), so the
 * model writes text for fixed slots only and cannot invent a page, a link or
 * a contact detail. Pure: no AI, no network.
 */

/**
 * What is sent for one slot at most, and for every slot together
 * (`totalChars`, P8.6b), so a large site stays a small request. `listItems`
 * caps the items of a list section (features, FAQ, testimonials, team,
 * pricing, custom blocks).
 */
export const SCRAPE_LIMITS = {
  blocksPerSlot: 6,
  paragraphsPerBlock: 6,
  paragraphChars: 500,
  slotChars: 3000,
  totalChars: 15000,
  serviceItems: 8,
  listItems: 8,
  /** The most pictures a gallery imports (P8.6c). */
  galleryPictures: 12,
} as const;

/**
 * Every slot the URL path writes (P8.6b), in the order the source text is
 * given room in the request: the questionnaire's slots first, then the
 * section types only a scraped site has text for.
 */
export const SCRAPE_SLOTS = [
  "hero",
  "about",
  "services",
  "contact",
  "cta",
  "features",
  "faq",
  "pricing",
  "team",
  "testimonials",
  "gallery",
  "custom",
] as const;
export type ScrapeSlot = (typeof SCRAPE_SLOTS)[number];

/** The slots whose answer is a list the model may leave empty (the source had none). */
export const LIST_SLOTS = [
  "features",
  "faq",
  "testimonials",
  "team",
  "pricing",
  "custom",
] as const;
export type ListSlot = (typeof LIST_SLOTS)[number];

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
  slots: ScrapeSlot[];
}

export interface ScrapePlan extends ContentPlan<ScrapeSlot> {
  /** Every page read, in crawl order (the first is the home page). Not sent to the AI. */
  sourcePages: SourcePageUse[];
  /** The source text each slot is written from (what the prompt sends). */
  sources: Partial<Record<ScrapeSlot, SourceBlock[]>>;
  /** The picture addresses of each slot's source, kept for P7.4 (no media is added here). */
  pictures: Partial<Record<ScrapeSlot, ScrapedImage[]>>;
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
  /** The most items each planned list section may have (counted from the source text sent). */
  itemsMax: Partial<Record<ListSlot, number>>;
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
type Kind = Exclude<ScrapeSlot, "hero" | "cta" | "custom">;
const KINDS: readonly Kind[] = [
  "about",
  "services",
  "contact",
  "features",
  "faq",
  "pricing",
  "team",
  "testimonials",
  "gallery",
];

/**
 * Words that say what a page (by its address) or a block (by its heading) is
 * about. The first match wins, so the narrower kinds come before services and
 * about (a "Meet the team" heading is the team, not the about, since P8.6b).
 */
const KIND_WORDS: readonly [Kind, RegExp][] = [
  [
    "contact",
    /\b(contact|get in touch|find us|visit|location|locations|opening hours)\b/i,
  ],
  ["faq", /\b(faqs?|frequently asked|questions)\b/i],
  [
    "testimonials",
    /\b(testimonials?|reviews?|kind words|what (?:our |people |they )?(?:customers|clients|students|guests|patients|people) say)\b/i,
  ],
  ["pricing", /\b(pricing|prices?|price list|rates|fees|packages)\b/i],
  ["team", /\b(team|meet us|our people|staff)\b/i],
  ["features", /\b(why choose|why us|features|benefits)\b/i],
  [
    "gallery",
    /\b(gallery|galleries|portfolio|our work|photos|photographs|pictures)\b/i,
  ],
  [
    "services",
    /\b(services?|what we do|what we offer|offer|offers|menu|products?|treatments?|solutions|classes|courses|lessons)\b/i,
  ],
  ["about", /\b(about|our story|story|who we are|history)\b/i],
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

/**
 * The blocks as sent: replaced, capped per paragraph, block and slot, and at
 * most `room` characters (what is left of `SCRAPE_LIMITS.totalChars`).
 */
function toSource(
  blocks: readonly ExtractedBlock[],
  redact: (text: string) => string,
  room: number = SCRAPE_LIMITS.slotChars,
): SourceBlock[] {
  const out: SourceBlock[] = [];
  let budget = Math.min(SCRAPE_LIMITS.slotChars, room);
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

const charsOf = (blocks: readonly SourceBlock[]) =>
  blocks.reduce(
    (sum, block) =>
      sum + block.heading.length + block.paragraphs.join("").length,
    0,
  );

/**
 * Each block's slot: its parent's, when it sits under a heading that said the
 * slot (an "FAQ" heading, then a heading per question, P8.6b), else by its own
 * heading. A block at the parent's level or above ends the parent.
 */
function kindsOf(blocks: readonly ExtractedBlock[]): (Kind | undefined)[] {
  let parent: { kind: Kind; level: number } | null = null;
  return blocks.map((block) => {
    // A sub-heading belongs to its parent, whatever its own words say.
    if (parent && block.level > parent.level) return parent.kind;
    const own = kindOf(block.heading);
    parent = own && block.level > 0 ? { kind: own, level: block.level } : null;
    return own;
  });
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
 * - The first page is the home page. Another page is about, services,
 *   contact, features, FAQ, pricing, team or testimonials by its address
 *   (`/about-us`, `/menu`, `/faq`) or else its first heading; all its blocks
 *   feed that slot. On the home page and on any other page, a block feeds a
 *   slot when its heading says so ("Our story", "What we offer", "Visit
 *   us"), or when it sits under such a heading (`kindsOf`, P8.6b).
 * - The hero is written from the home page's first `h1` block (else its first
 *   block that feeds no slot). The about is written from the about material;
 *   when there is none, from the home page's other blocks, and from the hero's
 *   block itself when that has more than one paragraph (a page with no
 *   headings). When the about has its own material, the home page's other
 *   blocks become a custom section instead (P8.6b), so no text is lost.
 * - Services and the list sections exist when some source text is about
 *   them. Contact exists only when the source gives an email, phone or
 *   address (`mailto:`, `tel:`, `<address>`), and those are what it shows. A
 *   call to action is on home when contact has its own page.
 * - About, services and contact get their own page when the source had a page
 *   for them, else they go on the home page; the other slots always go on
 *   home (giving them pages is P8.7). The slots of each page are put in the
 *   template's order.
 * - The source text of every slot together is capped
 *   (`SCRAPE_LIMITS.totalChars`), given out in `SCRAPE_SLOTS` order; a slot
 *   left with no room is not written, and the warnings say so.
 *
 * Throws `ScrapeMappingError("no_text")` when there is no text to write from.
 */
export function planScrapedSite(
  site: SiteExtract,
  template: SiteTemplate = DEFAULT_TEMPLATE,
): ScrapePlan {
  const [home, ...others] = site.pages;
  const warnings: string[] = [];
  const material = Object.fromEntries(
    KINDS.map((kind) => [kind, [] as ExtractedBlock[]]),
  ) as Record<Kind, ExtractedBlock[]>;
  const hadPage = new Set<Kind>();
  const homeRest: ExtractedBlock[] = [];
  const sourcePages: SourcePageUse[] = [];
  /** The slots a page's blocks fed, once each, in order. */
  const fed = (url: string, slots: ScrapeSlot[]) =>
    sourcePages.push({ url, slots: [...new Set(slots)] });

  if (home) {
    const kinds: ScrapeSlot[] = ["hero"];
    const blocks = home.blocks.filter(hasText);
    kindsOf(blocks).forEach((kind, index) => {
      const block = blocks[index]!;
      if (kind) {
        material[kind].push(block);
        kinds.push(kind);
      } else homeRest.push(block);
    });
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
    const kinds: ScrapeSlot[] = [];
    kindsOf(blocks).forEach((blockKind, index) => {
      if (!blockKind) return;
      material[blockKind].push(blocks[index]!);
      kinds.push(blockKind);
    });
    fed(page.url, kinds);
    if (kinds.length === 0) {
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
  const leftOver = homeRest.filter((block) => block !== heroBlock);
  let custom: ExtractedBlock[] = [];
  if (material.about.length === 0) {
    material.about = leftOver;
    if (material.about.length === 0 && heroBlock) {
      if (heroBlock.paragraphs.length > 1) material.about = [heroBlock];
    }
    if (material.about.length > 0) sourcePages[0]?.slots.push("about");
  } else if (leftOver.length > 0) {
    custom = leftOver;
    sourcePages[0]?.slots.push("custom");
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
  let room = SCRAPE_LIMITS.totalChars;
  const sources: ScrapePlan["sources"] = {};
  if (heroBlock) {
    sources.hero = toSource([heroBlock], redact, room);
    room -= charsOf(sources.hero);
  } else sources.hero = [];
  const pictures: ScrapePlan["pictures"] = {};
  const heroPictures = heroBlock ? picturesOf([heroBlock]) : [];
  if (heroPictures.length) pictures.hero = heroPictures;

  const blocksOf = (slot: ScrapeSlot): ExtractedBlock[] =>
    slot === "custom"
      ? custom
      : slot === "hero" || slot === "cta"
        ? []
        : material[slot];
  const written = new Set<ScrapeSlot>(["hero"]);
  const contactPage = hasContact && hadPage.has("contact");
  for (const slot of SCRAPE_SLOTS) {
    if (slot === "hero") continue;
    if (slot === "cta") {
      if (contactPage) written.add("cta");
      continue;
    }
    if (slot === "contact" && !hasContact) continue;
    const blocks = blocksOf(slot);
    // Contact exists whenever there are details to show, text or not.
    if (blocks.length === 0 && slot !== "contact") continue;
    // A gallery is its pictures: two at least, the hero's left out (P8.6c).
    const galleryPictures =
      slot === "gallery"
        ? picturesOf(blocks)
            .filter(
              (image) => !heroPictures.some((hero) => hero.src === image.src),
            )
            .slice(0, SCRAPE_LIMITS.galleryPictures)
        : [];
    if (slot === "gallery" && galleryPictures.length < 2) {
      warnings.push(
        "The old site's gallery has fewer than two pictures, so the new site has no gallery.",
      );
      continue;
    }
    const sent = toSource(blocks, redact, room);
    if (slot !== "contact" && charsOf(sent) === 0) {
      warnings.push(
        `Left out to keep the request small: the ${slot} text of the old site.`,
      );
      continue;
    }
    room -= charsOf(sent);
    written.add(slot);
    sources[slot] = sent;
    // The hero's pictures are not offered twice.
    const own =
      slot === "gallery"
        ? galleryPictures
        : picturesOf(blocks).filter(
            (image) => !heroPictures.some((hero) => hero.src === image.src),
          );
    if (own.length) pictures[slot] = own;
  }

  const homePage: PlannedPage<ScrapeSlot> = {
    pageId: "page_home",
    slug: "",
    slots: ["hero"],
  };
  const planned: PlannedPage<ScrapeSlot>[] = [homePage];
  for (const slot of SCRAPE_SLOTS) {
    if (slot === "hero" || !written.has(slot)) continue;
    const ownPage =
      (slot === "about" || slot === "services" || slot === "contact") &&
      hadPage.has(slot);
    if (ownPage) {
      planned.push({ pageId: `page_${slot}`, slug: slot, slots: [slot] });
    } else {
      homePage.slots.push(slot);
    }
  }
  for (const page of planned) {
    const kind: PageOption =
      page.slug === "" ? "home" : (page.slug as PageOption);
    page.slots = orderSections(template, kind, page.slots);
  }

  const contactAt = planned.find((page) => page.slots.includes("contact"));
  const heroButton = !contactAt
    ? null
    : contactAt === homePage
      ? ({ kind: "anchor" } as const)
      : ({ kind: "page", pageId: contactAt.pageId } as const);

  const count = (slot: ScrapeSlot) =>
    (sources[slot] ?? []).reduce(
      (sum, block) => sum + block.paragraphs.length,
      0,
    );
  const itemsMax: ScrapePlan["itemsMax"] = {};
  for (const slot of LIST_SLOTS) {
    if (!written.has(slot)) continue;
    itemsMax[slot] = Math.min(
      SCRAPE_LIMITS.listItems,
      Math.max(1, (sources[slot]?.length ?? 0) + count(slot)),
    );
  }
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
      Math.max(1, count("services")),
    ),
    itemsMax,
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
  // P8.6b. An empty list means the source had none: the section is left out.
  features?: {
    heading: string;
    items: { title: string; description: string }[];
  };
  testimonials?: {
    heading: string;
    items: { quote: string; author: string; role?: string }[];
  };
  team?: {
    heading: string;
    members: { name: string; role: string; bio?: string }[];
  };
  pricing?: {
    heading: string;
    plans: {
      name: string;
      price: string;
      period?: string;
      description?: string;
      features: string[];
    }[];
  };
  custom?: { blocks: { heading?: string; body: string }[] };
  /** P8.6c: the heading only; the pictures are code's. */
  gallery?: { heading: string };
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
  /** A list of at most the plan's count for `slot`; empty when the source had none. */
  const list = <T extends z.ZodType>(slot: ListSlot, item: T) => {
    const most = plan.itemsMax[slot] ?? SCRAPE_LIMITS.listItems;
    return z
      .array(item)
      .max(most, `Write at most ${most}, only ones the source gives`);
  };
  const optional = (limit: number) => plainText(limit).optional();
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
    cta: faqAndCtaShapes.cta,
    faq: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      items: list(
        "faq",
        z.strictObject({
          question: plainText(TEXT_LIMITS.question),
          answer: plainText(TEXT_LIMITS.answer),
        }),
      ),
    }),
    features: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      items: list(
        "features",
        z.strictObject({
          title: plainText(TEXT_LIMITS.itemTitle),
          description: plainText(TEXT_LIMITS.itemDescription),
        }),
      ),
    }),
    testimonials: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      items: list(
        "testimonials",
        z.strictObject({
          quote: plainText(TEXT_LIMITS.answer),
          author: plainText(TEXT_LIMITS.itemTitle),
          role: optional(TEXT_LIMITS.itemTitle),
        }),
      ),
    }),
    team: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      members: list(
        "team",
        z.strictObject({
          name: plainText(TEXT_LIMITS.itemTitle),
          role: plainText(TEXT_LIMITS.itemTitle),
          bio: optional(TEXT_LIMITS.itemDescription),
        }),
      ),
    }),
    pricing: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      plans: list(
        "pricing",
        z.strictObject({
          name: plainText(TEXT_LIMITS.itemTitle),
          price: plainText(TEXT_LIMITS.price),
          period: optional(TEXT_LIMITS.itemTitle),
          description: optional(TEXT_LIMITS.itemDescription),
          features: z.array(plainText(TEXT_LIMITS.itemTitle)).max(8),
        }),
      ),
    }),
    gallery: z.strictObject({ heading: plainText(TEXT_LIMITS.heading) }),
    custom: z.strictObject({
      blocks: list(
        "custom",
        z.strictObject({
          heading: optional(TEXT_LIMITS.heading),
          body: plainText(TEXT_LIMITS.paragraph),
        }),
      ),
    }),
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
