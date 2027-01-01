import { brandToTokens } from "./brand";
import {
  PAGE_OPTIONS,
  questionnaireAnswersSchema,
  questionnaireSource,
  type PageOption,
  type QuestionnaireAnswers,
} from "./questionnaire";
import { siteSpecSchema, type SiteSpec } from "./schema";
import { DEFAULT_TEMPLATE, findTemplate, type SiteTemplate } from "./templates";
import { CURRENT_SCHEMA_VERSION } from "./version";

/**
 * The first spec of a questionnaire site (P3.2): everything the answers and the
 * template decide without an AI call, so the answers can be stored the moment
 * they are complete.
 *
 * - `meta` and SEO from the business (name, language, tagline or description).
 * - `source` holds the answers, kept for re-generation.
 * - One page per page asked for, in the order of `PAGE_OPTIONS`, **with no
 *   sections yet**: the content is P3.3's (AI), written into the slots and in
 *   the order the template (P3.5) gives. The header links to every page.
 * - Design tokens: the brand style (`brandToTokens`, P3.4) over the template's
 *   tokens, and `design.template` is the template's id. The default template
 *   is `DEFAULT_TEMPLATE`.
 *
 * Pure and deterministic: the caller passes the id, the time and the author.
 * The repository replaces `meta.id`, `meta.version`, `meta.updatedAt` and
 * `meta.updatedBy` on write anyway. The result is parsed with `siteSpecSchema`.
 */

/** Page titles (and the header labels) until the generation writes its own. */
const PAGE_TITLES: Record<PageOption, string> = {
  home: "Home",
  about: "About",
  services: "Services",
  contact: "Contact",
};

/** The home page has the empty slug; the others use their option name. */
const slugOf = (page: PageOption) => (page === "home" ? "" : page);

/** The longest SEO description we write (search engines show about this much). */
export const SEO_DESCRIPTION_MAX = 160;

/** `text` cut at a word boundary to at most `max` characters, with an ellipsis if it was cut. */
function shorten(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export interface StarterSpecInput {
  /** An id that passes the spec's id rule; the repository replaces it. */
  siteId: string;
  /** ISO date-time. */
  now: string;
  /** The user id of the author. */
  updatedBy: string;
  /** The template to build from; the one the answers name, else `DEFAULT_TEMPLATE`, when absent. */
  template?: SiteTemplate;
}

/**
 * The template the answers name (`brand.template`, P10.2), or `DEFAULT_TEMPLATE`
 * when they name none or one this code does not know.
 */
export function templateForAnswers(
  answers: QuestionnaireAnswers,
): SiteTemplate {
  const id = answers.brand.template;
  return (id === undefined ? undefined : findTemplate(id)) ?? DEFAULT_TEMPLATE;
}

/** The id of the gallery that holds the photos of "Proof and Photos" (P3.25b). */
export const PROOF_GALLERY_ID = "gallery_proof";

/**
 * The photos of the answers as media (each with the description the person
 * wrote, word for word) and the one gallery that lists them in order, or
 * nothing when there are none. The gallery section that shows it is put on the
 * home page by `applyContent`.
 */
function photoMedia(answers: QuestionnaireAnswers) {
  const photos = answers.proof?.photos ?? [];
  const media = photos.map(({ url, width, height, alt }, index) => ({
    id: `photo_${index + 1}`,
    kind: "image" as const,
    url,
    alt,
    width,
    height,
  }));
  return {
    media,
    galleries:
      media.length > 0
        ? [
            {
              id: PROOF_GALLERY_ID,
              items: media.map(({ id }) => ({ mediaId: id })),
            },
          ]
        : [],
  };
}

export function starterSpec(
  answers: QuestionnaireAnswers,
  { siteId, now, updatedBy, template: given }: StarterSpecInput,
): SiteSpec {
  const checked = questionnaireAnswersSchema.parse(answers);
  const { business } = checked;
  const template = given ?? templateForAnswers(checked);
  const pages = PAGE_OPTIONS.filter((page) =>
    checked.pages.wanted.includes(page),
  );
  // An uploaded logo (P3.14): the picture is the header logo, its small copy
  // the browser-tab icon (the picture itself when there is no copy).
  const { logo } = checked.brand;
  const logoMedia = logo
    ? [
        {
          id: "logo",
          kind: "image" as const,
          url: logo.url,
          alt: business.name,
          width: logo.width,
          height: logo.height,
        },
        ...(logo.icon
          ? [
              {
                id: "icon",
                kind: "image" as const,
                url: logo.icon.url,
                alt: business.name,
                width: logo.icon.width,
                height: logo.icon.height,
              },
            ]
          : []),
      ]
    : [];
  const photos = photoMedia(checked);
  return siteSpecSchema.parse({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    meta: {
      id: siteId,
      name: business.name,
      language: business.language,
      status: "draft",
      layout: "single",
      seo: {
        titleTemplate: `%s | ${business.name}`,
        description: shorten(
          business.tagline ?? business.description,
          SEO_DESCRIPTION_MAX,
        ),
      },
      version: 1,
      updatedAt: now,
      updatedBy,
      ...(logo ? { logo: "logo", favicon: logo.icon ? "icon" : "logo" } : {}),
    },
    source: questionnaireSource(checked),
    design: {
      template: template.id,
      tokens: brandToTokens(checked.brand, template).tokens,
    },
    pages: pages.map((page) => ({
      id: `page_${page}`,
      slug: slugOf(page),
      title: PAGE_TITLES[page],
      sections: [],
    })),
    mediaLibrary: [...logoMedia, ...photos.media],
    galleries: photos.galleries,
    blog: { posts: [], settings: { postsPerPage: 10, categories: [] } },
    navigation: {
      header: pages.map((page) => ({
        label: PAGE_TITLES[page],
        target: { kind: "page", pageId: `page_${page}` },
      })),
      footer: [],
    },
    forms: [],
    redirects: [],
  });
}
