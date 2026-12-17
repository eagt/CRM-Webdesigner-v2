import { ADDED_PAGE_ID_PREFIX, siteSpecSchema, type SiteSpec } from "@/spec";
import { pageSlugSchema } from "@/spec/primitives";

/** Adding a page by hand (X.13). Pure: spec in, new spec out. */

export interface NewPage {
  title: string;
  /** The page's address, without the leading slash. */
  slug: string;
  /** As pasted or typed. */
  text: string;
  /** Also link the page from the footer menu. */
  footerLink: boolean;
  /** Also link the page from the navbar (the header menu). */
  navbarLink: boolean;
}

export type AddPageRefusal =
  "no-title" | "no-text" | "bad-address" | "taken" | "redirected" | "invalid";

export type AddPageResult =
  | { ok: true; spec: SiteSpec; pageId: string }
  | { ok: false; reason: AddPageRefusal };

/** An address made from a title: `Política de Privacidad` -> `politica-de-privacidad`. */
export function suggestedSlug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The text with every line as a paragraph of its own. A text block draws
 * paragraphs (split at blank lines), so a single line break would otherwise
 * run a list's lines together. No word is changed.
 */
function asParagraphs(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n\n");
}

const newId = (prefix: string) =>
  `${prefix}${crypto.randomUUID().replace(/-/g, "")}`;

export function addPage(spec: SiteSpec, input: NewPage): AddPageResult {
  const refuse = (reason: AddPageRefusal) => ({ ok: false as const, reason });
  const title = input.title.trim();
  const body = asParagraphs(input.text);
  const slug = input.slug.trim();
  if (title === "") return refuse("no-title");
  if (body === "") return refuse("no-text");
  if (slug === "" || !pageSlugSchema.safeParse(slug).success) {
    return refuse("bad-address");
  }
  if (spec.pages.some((page) => page.slug === slug)) return refuse("taken");
  if (spec.redirects.some((r) => r.from.toLowerCase() === `/${slug}`)) {
    return refuse("redirected");
  }

  const pageId = newId(ADDED_PAGE_ID_PREFIX);
  const home = spec.pages.find((page) => page.slug === "") ?? spec.pages[0];
  const footer = home?.sections.find((section) => section.type === "footer");
  const link = { label: title, target: { kind: "page", pageId } };
  const { header, footer: footerMenu } = spec.navigation;
  const parsed = siteSpecSchema.safeParse({
    ...spec,
    pages: [
      ...spec.pages,
      {
        id: pageId,
        slug,
        title,
        sections: [
          {
            id: newId("sec_added_"),
            type: "custom",
            variant: "default",
            visible: true,
            media: [],
            content: {
              blocks: [
                { kind: "heading", heading: title },
                { kind: "text", body },
              ],
            },
          },
          ...(footer ? [{ ...footer, id: newId("sec_added_") }] : []),
        ],
      },
    ],
    navigation: {
      ...spec.navigation,
      header: input.navbarLink ? [...header, link] : header,
      footer: input.footerLink ? [...footerMenu, link] : footerMenu,
    },
  });
  return parsed.success
    ? { ok: true, spec: parsed.data, pageId }
    : refuse("invalid");
}
