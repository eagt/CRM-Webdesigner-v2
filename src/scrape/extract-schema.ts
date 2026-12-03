import { z } from "zod";
import { hexColorSchema, httpUrlSchema } from "@/spec/primitives";
import { DEFAULT_MAX_PAGES } from "./crawl";
import type { SiteExtract } from "./extract";

/**
 * The shape of `SiteExtract` as a strict schema with limits (P7.10). The
 * import reads a site in one request and generates it in the next, after the
 * person confirms the colours and fonts; between the two the extract is held
 * by the browser, so when it comes back it is user input and is checked here
 * before the AI or the picture import sees it.
 *
 * Addresses that are fetched or turned into redirects (pages, pictures, the
 * logo) must be http(s); the picture import fetches them through the guard
 * anyway (P7.8). The limits are far above what one crawl of
 * `DEFAULT_MAX_PAGES` gives a real site, and keep a crafted request small.
 */
export const EXTRACT_LIMITS = {
  /** A title, heading, paragraph, label, alt text or footer line. */
  text: 20_000,
  /** An address. */
  url: 2_048,
  /** Blocks on a page; paragraphs, pictures or links in a block; lines and details. */
  items: 500,
  /** Colours of one role, and fonts. */
  styles: 200,
} as const;

const text = z.string().max(EXTRACT_LIMITS.text);
const url = httpUrlSchema.max(EXTRACT_LIMITS.url);
const list = <T extends z.ZodType>(item: T) =>
  z.array(item).max(EXTRACT_LIMITS.items);
const count = z.number().int().nonnegative();

const imageSchema = z.strictObject({ src: url, alt: text });
const linkSchema = z.strictObject({
  label: text,
  href: z.string().max(EXTRACT_LIMITS.url),
});

const blockSchema = z.strictObject({
  level: z.number().int().min(0).max(3),
  heading: text,
  paragraphs: list(text),
  images: list(imageSchema),
  links: list(linkSchema),
});

const pageSchema = z.strictObject({
  url,
  title: text,
  description: text,
  language: z.string().max(64),
  blocks: list(blockSchema),
  footer: list(text),
  contact: z.strictObject({
    emails: list(text),
    phones: list(text),
    addresses: list(text),
  }),
});

const colourUses = z
  .array(z.strictObject({ hex: hexColorSchema, count }))
  .max(EXTRACT_LIMITS.styles);

export const siteExtractSchema = z.strictObject({
  pages: z.array(pageSchema).min(1).max(DEFAULT_MAX_PAGES),
  navigation: list(linkSchema),
  logo: imageSchema.nullable(),
  colours: z.strictObject({
    themeColor: hexColorSchema.optional(),
    background: colourUses,
    text: colourUses,
    accent: colourUses,
  }),
  fonts: z
    .array(
      z.strictObject({
        family: z.string().max(200),
        count,
        googleFonts: z.boolean(),
      }),
    )
    .max(EXTRACT_LIMITS.styles),
}) satisfies z.ZodType<SiteExtract>;

const fits = (address: string) => {
  if (address.length > EXTRACT_LIMITS.url) return false;
  return httpUrlSchema.safeParse(address).success;
};
const cut = (value: string, max: number = EXTRACT_LIMITS.text) =>
  value.length > max ? value.slice(0, max) : value;
const first = <T>(items: readonly T[], max: number = EXTRACT_LIMITS.items) =>
  items.slice(0, max);

/**
 * The extract cut to `EXTRACT_LIMITS`, so it always passes
 * `siteExtractSchema` (P7.10). Text is cut at the limit; lists keep their
 * first items; a picture or link whose address is too long or not http(s) is
 * left out, because a cut address leads nowhere. An extract within the limits
 * comes back equal.
 */
export function clipExtract(site: SiteExtract): SiteExtract {
  const image = (items: readonly { src: string; alt: string }[]) =>
    first(items.filter((i) => fits(i.src))).map((i) => ({
      src: i.src,
      alt: cut(i.alt),
    }));
  const links = (items: readonly { label: string; href: string }[]) =>
    first(items.filter((l) => l.href.length <= EXTRACT_LIMITS.url)).map(
      (l) => ({ label: cut(l.label), href: l.href }),
    );
  const texts = (items: readonly string[]) => first(items).map((t) => cut(t));
  const colours = (items: readonly { hex: string; count: number }[]) =>
    first(items, EXTRACT_LIMITS.styles);
  return {
    pages: site.pages.map((page) => ({
      url: page.url,
      title: cut(page.title),
      description: cut(page.description),
      language: cut(page.language, 64),
      blocks: first(page.blocks).map((block) => ({
        level: block.level,
        heading: cut(block.heading),
        paragraphs: texts(block.paragraphs),
        images: image(block.images),
        links: links(block.links),
      })),
      footer: texts(page.footer),
      contact: {
        emails: texts(page.contact.emails),
        phones: texts(page.contact.phones),
        addresses: texts(page.contact.addresses),
      },
    })),
    navigation: links(site.navigation),
    logo:
      site.logo && fits(site.logo.src)
        ? { ...site.logo, alt: cut(site.logo.alt) }
        : null,
    colours: {
      ...(site.colours.themeColor === undefined
        ? {}
        : { themeColor: site.colours.themeColor }),
      background: colours(site.colours.background),
      text: colours(site.colours.text),
      accent: colours(site.colours.accent),
    },
    fonts: first(site.fonts, EXTRACT_LIMITS.styles).map((font) => ({
      ...font,
      family: cut(font.family, 200),
    })),
  };
}
