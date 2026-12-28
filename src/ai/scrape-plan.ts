import { z } from "zod";
import { DEFAULT_TEMPLATE, orderSections, type SiteTemplate } from "@/spec";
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
  scrapedText as plainText,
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
  /**
   * The room kept for each page of its own (P8.7), up to half of
   * `totalChars`, so a site with many pages still gets text for each.
   */
  pageChars: 1500,
  /** The longest address a page of its own gets, so its ids stay within 64 characters. */
  slugChars: 40,
  /** The longest title (and header link) a page of its own gets. */
  titleChars: 40,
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
  /** P8.7: the page of its own it became, when it became one. */
  pageId?: string;
}

/**
 * The section types a page of its own can have (P8.7): the ones its own text
 * can fill. Contact shows the site's details and a gallery the site's one
 * imported gallery, so on a page of its own their text is a custom section.
 */
export const OWN_PAGE_SLOTS = [
  "about",
  "services",
  "features",
  "faq",
  "pricing",
  "team",
  "testimonials",
  "custom",
] as const;
export type OwnPageSlot = (typeof OWN_PAGE_SLOTS)[number];

/** What a page of its own is written from (P8.7): like the plan's, for that page alone. */
export interface OwnPageSource {
  /** Its title and header link: its old address's words, else its first heading. */
  title: string;
  sources: Partial<Record<OwnPageSlot, SourceBlock[]>>;
  pictures: Partial<Record<OwnPageSlot, ScrapedImage[]>>;
  servicesMax: number;
  itemsMax: Partial<Record<ListSlot, number>>;
}

/**
 * A page of the new site. `own` is set on a page of its own (P8.7): a page
 * read that no single slot takes, whose sections are written under
 * `pages.<pageId>` in the answer.
 */
export interface ScrapePlannedPage extends PlannedPage<ScrapeSlot> {
  own?: OwnPageSource;
}

/** The title of the home page and of each kind's page. */
export const KIND_PAGE_TITLES: Record<string, string> = {
  "": "Home",
  about: "About",
  services: "Services",
  contact: "Contact",
  features: "Features",
  faq: "FAQ",
  pricing: "Pricing",
  team: "Team",
  testimonials: "Testimonials",
  gallery: "Gallery",
};

export interface ScrapePlanOptions {
  /**
   * Page addresses the new site must not take (P8.7): the stored blog's post,
   * list and category pages when a site is imported again.
   */
  reserved?: readonly string[];
}

export interface ScrapePlan extends Omit<ContentPlan<ScrapeSlot>, "pages"> {
  /** Home, then each kind's page, then the pages of their own, then contact. */
  pages: ScrapePlannedPage[];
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
// A page of its own: address and title (P8.7)
// ---------------------------------------------------------------------------

/** Lowercase words joined by hyphens, accents dropped (as `categorySlugs`). */
const slugWords = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** A file ending a server adds to a page's address, not part of its name. */
const FILE_ENDING = /\.(html?|php\d?|aspx?|jsp|cfm)$/i;

/** The segments of a page's old path, decoded, without a file ending or an index file. */
function pathSegments(url: string): string[] {
  const raw = new URL(url).pathname;
  let path: string;
  try {
    path = decodeURIComponent(raw);
  } catch {
    path = raw;
  }
  const segments = path
    .split("/")
    .map((segment) => segment.replace(FILE_ENDING, ""))
    .filter((segment) => segment !== "");
  const last = segments.at(-1)?.toLowerCase();
  if (last === "index" || last === "default") segments.pop();
  return segments;
}

const trimSlug = (slug: string) => slug.replace(/[-/]+$/, "");

/** A valid page address from an old path, at most `slugChars` long ("page" when nothing is left). */
function slugFromPath(url: string): string {
  const slug = pathSegments(url).map(slugWords).filter(Boolean).join("/");
  return trimSlug(slug.slice(0, SCRAPE_LIMITS.slugChars)) || "page";
}

/** `base`, or `base-2`, `base-3`… still within `slugChars`, the first not taken. */
function uniqueSlug(base: string, taken: Set<string>): string {
  let slug = base;
  for (let n = 2; taken.has(slug); n++) {
    const suffix = `-${n}`;
    slug = `${trimSlug(base.slice(0, SCRAPE_LIMITS.slugChars - suffix.length))}${suffix}`;
  }
  taken.add(slug);
  return slug;
}

/** The id of a page of its own: its address with `_` for `/` (a slug has no `_`, so ids stay unique). */
const ownPageId = (slug: string) => `page_${slug.replace(/\//g, "_")}`;

/**
 * A page's title: its old address's last words ("Areas We Cover"), unless
 * they are not words or another page has that title; then its first heading;
 * else "Page n".
 */
function ownPageTitle(
  page: ExtractedPage,
  blocks: readonly ExtractedBlock[],
  titles: Set<string>,
  n: number,
): string {
  const words = (pathSegments(page.url).at(-1) ?? "")
    .replace(/[-_.+]+/g, " ")
    .trim();
  const fromPath =
    (words.match(/\p{L}/gu) ?? []).length >= 2
      ? `${words.charAt(0).toUpperCase()}${words.slice(1)}`
      : "";
  const heading = blocks.find((block) => block.heading)?.heading ?? "";
  const candidates = [fromPath, heading]
    .map((text) => cut(text, SCRAPE_LIMITS.titleChars))
    .filter(Boolean);
  const title =
    candidates.find((text) => !titles.has(text.toLowerCase())) ??
    candidates[0] ??
    `Page ${n}`;
  titles.add(title.toLowerCase());
  return title;
}

/** The section a block of a page of its own feeds: its kind's, when a page can have it, else custom. */
const ownSlotOf = (kind: Kind | undefined): OwnPageSlot =>
  kind && (OWN_PAGE_SLOTS as readonly string[]).includes(kind)
    ? (kind as OwnPageSlot)
    : "custom";

/** How many items a list may have: one per block and paragraph sent, at least one, at most the cap. */
function itemsFor(blocks: readonly SourceBlock[], cap: number): number {
  const count = blocks.reduce((sum, block) => sum + block.paragraphs.length, 0);
  return Math.min(cap, Math.max(1, blocks.length + count));
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

/**
 * The plan for a scraped site:
 *
 * - The first page is the home page. Another page is about, services,
 *   contact, features, FAQ, pricing, team, testimonials or gallery by its
 *   address (`/about-us`, `/menu`, `/faq`) or else its first heading; the
 *   first page of each kind feeds that kind's slot, with the home page's
 *   blocks about it ("Our story", "What we offer", "Visit us", or a block under
 *   such a heading, `kindsOf`, P8.6b).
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
 * - A slot gets its own page, at the kind's address (`about`, `faq`), when the
 *   source had a page for it; else it goes on the home page. The slots of
 *   each page are put in the template's order.
 * - P8.7: every other page read with text is a page of its own (`own`): at its
 *   old path made valid (`slugFromPath`) and unique (never home, `home`, a
 *   kind's address or a `reserved` one), its blocks by kind into the section
 *   types a page can have (`OWN_PAGE_SLOTS`), a custom section for the rest.
 *   So is a kind's page whose slot cannot be written (a contact page with no
 *   details). A page with no text is not used, and the warnings say so.
 * - Pages: home, the kinds' pages, the pages of their own in the order read,
 *   contact last.
 * - The source text of every slot and page together is capped
 *   (`SCRAPE_LIMITS.totalChars`): the slots first, in `SCRAPE_SLOTS` order,
 *   with room kept for the pages of their own (`pageChars` each, at most half),
 *   which then share what is left. A slot or a page left with no room is not
 *   written, and the warnings say so.
 *
 * Throws `ScrapeMappingError("no_text")` when there is no text to write from.
 */
export function planScrapedSite(
  site: SiteExtract,
  template: SiteTemplate = DEFAULT_TEMPLATE,
  options: ScrapePlanOptions = {},
): ScrapePlan {
  const [home, ...others] = site.pages;
  const warnings: string[] = [];
  const material = Object.fromEntries(
    KINDS.map((kind) => [kind, [] as ExtractedBlock[]]),
  ) as Record<Kind, ExtractedBlock[]>;
  /** The first page of each kind: that kind's page. */
  const kindPage = new Map<Kind, Candidate>();
  /** Pages that may become pages of their own, in crawl order. */
  let candidates: Candidate[] = [];
  const homeRest: ExtractedBlock[] = [];
  const sourcePages: SourcePageUse[] = [];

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
    sourcePages.push({ url: home.url, slots: [...new Set(kinds)] });
  }
  others.forEach((page, order) => {
    const use: SourcePageUse = { url: page.url, slots: [] };
    sourcePages.push(use);
    const kind = pageKind(page);
    const candidate: Candidate = {
      page,
      use,
      order,
      ...(kind ? { kind } : {}),
    };
    if (kind && !kindPage.has(kind)) {
      kindPage.set(kind, candidate);
      material[kind].push(...page.blocks.filter(hasText));
      use.slots.push(kind);
    } else {
      candidates.push(candidate);
    }
  });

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
  // Room kept for the pages of their own (P8.7), at most half of the whole.
  const kept = Math.min(
    candidates.length * SCRAPE_LIMITS.pageChars,
    Math.floor(SCRAPE_LIMITS.totalChars / 2),
  );
  let room = SCRAPE_LIMITS.totalChars - kept;
  const sources: ScrapePlan["sources"] = {};
  if (heroBlock) {
    sources.hero = toSource([heroBlock], redact, room);
    room -= charsOf(sources.hero);
  } else sources.hero = [];
  const pictures: ScrapePlan["pictures"] = {};
  const heroPictures = heroBlock ? picturesOf([heroBlock]) : [];
  if (heroPictures.length) pictures.hero = heroPictures;
  const notHero = (images: ScrapedImage[]) =>
    images.filter((image) => !heroPictures.some((h) => h.src === image.src));

  const blocksOf = (slot: ScrapeSlot): ExtractedBlock[] =>
    slot === "custom"
      ? custom
      : slot === "hero" || slot === "cta"
        ? []
        : material[slot];
  const written = new Set<ScrapeSlot>(["hero"]);
  const contactPage = hasContact && kindPage.has("contact");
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
        ? notHero(picturesOf(blocks)).slice(0, SCRAPE_LIMITS.galleryPictures)
        : [];
    if (slot === "gallery" && galleryPictures.length < 2) {
      warnings.push(
        "The old site's gallery has fewer than two pictures, so the new site has no gallery.",
      );
      continue;
    }
    const sent = toSource(blocks, redact, room);
    if (slot !== "contact" && charsOf(sent) === 0) {
      // A kind's page left out here is tried again as a page of its own.
      if (!kindPage.has(slot as Kind)) {
        warnings.push(
          `Left out to keep the request small: the ${slot} text of the old site.`,
        );
      }
      continue;
    }
    room -= charsOf(sent);
    written.add(slot);
    sources[slot] = sent;
    // The hero's pictures are not offered twice.
    const own =
      slot === "gallery" ? galleryPictures : notHero(picturesOf(blocks));
    if (own.length) pictures[slot] = own;
  }

  // A kind's page whose slot is not written is a page of its own (P8.7).
  for (const [kind, candidate] of kindPage) {
    if (written.has(kind)) continue;
    kindPage.delete(kind);
    candidate.use.slots = [];
    candidates.push(candidate);
  }
  candidates = candidates.sort((a, b) => a.order - b.order);

  // Addresses: home, `home`, the reserved ones, then the kinds' pages, then
  // the pages of their own in the order read.
  const taken = new Set<string>([
    "",
    "home",
    ...(options.reserved ?? []).map((slug) => slug.toLowerCase()),
  ]);
  const titles = new Set<string>(["home"]);
  const homePage: ScrapePlannedPage = {
    pageId: "page_home",
    slug: "",
    slots: ["hero"],
  };
  const kindPages: ScrapePlannedPage[] = [];
  for (const slot of SCRAPE_SLOTS) {
    if (slot === "hero" || !written.has(slot)) continue;
    if (kindPage.has(slot as Kind)) {
      titles.add(KIND_PAGE_TITLES[slot]!.toLowerCase());
      kindPages.push({
        pageId: `page_${slot}`,
        slug: uniqueSlug(slot, taken),
        slots: [slot],
      });
    } else {
      homePage.slots.push(slot);
    }
  }
  homePage.slots = orderSections(template, "home", homePage.slots);

  // The pages of their own: their blocks by kind, then their share of the room.
  let roomLeft =
    SCRAPE_LIMITS.totalChars - charsOf(Object.values(sources).flat());
  const withText = candidates.filter((candidate) => {
    if (candidate.page.blocks.some(hasText)) return true;
    warnings.push(`Not used: ${candidate.page.url} (the page has no text).`);
    return false;
  });
  const ownPages: ScrapePlannedPage[] = [];
  withText.forEach((candidate, index) => {
    const blocks = candidate.page.blocks.filter(hasText);
    const groups = new Map<OwnPageSlot, ExtractedBlock[]>();
    const kinds = candidate.kind
      ? blocks.map(() => candidate.kind)
      : kindsOf(blocks);
    kinds.forEach((kind, i) => {
      const slot = ownSlotOf(kind);
      groups.set(slot, [...(groups.get(slot) ?? []), blocks[i]!]);
    });
    let share = Math.min(
      SCRAPE_LIMITS.slotChars,
      Math.floor(roomLeft / (withText.length - index)),
    );
    const own: OwnPageSource = {
      title: "",
      sources: {},
      pictures: {},
      servicesMax: 1,
      itemsMax: {},
    };
    for (const [slot, group] of groups) {
      const sent = toSource(group, redact, share);
      if (charsOf(sent) === 0) continue;
      share -= charsOf(sent);
      roomLeft -= charsOf(sent);
      own.sources[slot] = sent;
      const images = notHero(picturesOf(group));
      if (images.length) own.pictures[slot] = images;
      if (slot === "services") {
        own.servicesMax = Math.min(
          SCRAPE_LIMITS.serviceItems,
          Math.max(
            1,
            sent.reduce((n, b) => n + b.paragraphs.length, 0),
          ),
        );
      } else if ((LIST_SLOTS as readonly string[]).includes(slot)) {
        own.itemsMax[slot as ListSlot] = itemsFor(
          sent,
          SCRAPE_LIMITS.listItems,
        );
      }
    }
    const slots = Object.keys(own.sources) as OwnPageSlot[];
    if (slots.length === 0) {
      warnings.push(
        `Left out to keep the request small: the page ${candidate.page.url}.`,
      );
      return;
    }
    const slug = uniqueSlug(slugFromPath(candidate.page.url), taken);
    own.title = redact(
      ownPageTitle(candidate.page, blocks, titles, ownPages.length + 2),
    );
    const pageId = ownPageId(slug);
    candidate.use.pageId = pageId;
    candidate.use.slots = slots;
    ownPages.push({ pageId, slug, slots, own });
  });

  const contactAt = kindPages.find((page) => page.slots.includes("contact"));
  const planned: ScrapePlannedPage[] = [
    homePage,
    ...kindPages.filter((page) => page !== contactAt),
    ...ownPages,
    ...(contactAt ? [contactAt] : []),
  ];

  const contactHolder = planned.find(
    (page) => !page.own && page.slots.includes("contact"),
  );
  const heroButton = !contactHolder
    ? null
    : contactHolder === homePage
      ? ({ kind: "anchor" } as const)
      : ({ kind: "page", pageId: contactHolder.pageId } as const);

  const itemsMax: ScrapePlan["itemsMax"] = {};
  for (const slot of LIST_SLOTS) {
    if (!written.has(slot)) continue;
    itemsMax[slot] = itemsFor(sources[slot] ?? [], SCRAPE_LIMITS.listItems);
  }
  const count = (slot: ScrapeSlot) =>
    (sources[slot] ?? []).reduce(
      (sum, block) => sum + block.paragraphs.length,
      0,
    );
  const lang = home?.language ?? "";
  const seoDescription = description
    ? cut(redact(description), TEXT_LIMITS.seoDescription)
    : undefined;

  return {
    template,
    pages: planned,
    slots: planned.filter((page) => !page.own).flatMap((page) => page.slots),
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

/** A page read other than home, while the plan decides what it becomes. */
interface Candidate {
  page: ExtractedPage;
  use: SourcePageUse;
  /** Its place in the crawl. */
  order: number;
  kind?: Kind;
}

// ---------------------------------------------------------------------------
// The shape of the answer
// ---------------------------------------------------------------------------

/** The text of every slot (P7.3, P8.6b), without the pages of their own. */
export type ScrapedSlotsContent = Omit<GeneratedContent, "services"> & {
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

/** The text of a page of its own (P8.7): the slots it has. */
export type ScrapedPageContent = Partial<
  Pick<ScrapedSlotsContent, OwnPageSlot>
>;

export type ScrapedContent = ScrapedSlotsContent & {
  /** P8.7: each page of its own by its page id. */
  pages?: Record<string, ScrapedPageContent>;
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
  const shapes = slotShapes(plan, plan.heroButton !== null);
  const wanted = Object.fromEntries(
    plan.slots.map((slot) => [slot, shapes[slot]]),
  );
  // P8.7: each page of its own, by its id, with its own slots and counts.
  const own = plan.pages.filter((page) => page.own);
  const pages = Object.fromEntries(
    own.map((page) => {
      const its = slotShapes(page.own!, false);
      return [
        page.pageId,
        z.strictObject(
          Object.fromEntries(page.slots.map((slot) => [slot, its[slot]])),
        ),
      ];
    }),
  );
  // The keys depend on the plan, so TypeScript cannot see them: the type is
  // declared (`ScrapedContent`) and the tests check that they agree.
  return z.strictObject({
    siteName: plainText(TEXT_LIMITS.heading),
    ...(plan.writeSeo
      ? {
          seo: z.strictObject({
            description: plainText(TEXT_LIMITS.seoDescription),
          }),
        }
      : {}),
    ...wanted,
    ...(own.length > 0 ? { pages: z.strictObject(pages) } : {}),
  }) as unknown as ScrapedContentSchema;
}

/** The answer's shape of each slot, for the counts of the plan or of one page of its own. */
function slotShapes(
  counts: Pick<ScrapePlan, "servicesMax" | "itemsMax">,
  heroButton: boolean,
) {
  const max = counts.servicesMax;
  /** A list of at most the plan's count for `slot`; empty when the source had none. */
  const list = <T extends z.ZodType>(slot: ListSlot, item: T) => {
    const most = counts.itemsMax[slot] ?? SCRAPE_LIMITS.listItems;
    return z
      .array(item)
      .max(most, `Write at most ${most}, only ones the source gives`);
  };
  const optional = (limit: number) => plainText(limit).optional();
  const shapes: Record<ScrapeSlot, z.ZodType> = {
    hero: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      subheading: plainText(TEXT_LIMITS.subheading),
      ...(heroButton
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
    cta: z.strictObject({
      heading: plainText(TEXT_LIMITS.heading),
      body: plainText(TEXT_LIMITS.intro),
      buttonLabel: plainText(TEXT_LIMITS.buttonLabel),
    }),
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
  return shapes;
}
