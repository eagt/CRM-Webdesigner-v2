import { brandToTokens } from "./brand";
import {
  PAGE_OPTIONS,
  questionnaireAnswersSchema,
  questionnaireSource,
  type PageOption,
  type QuestionnaireAnswers,
} from "./questionnaire";
import { siteSpecSchema, type SiteSpec } from "./schema";
import { CURRENT_SCHEMA_VERSION } from "./version";

/**
 * The first spec of a questionnaire site (P3.2): everything the answers decide
 * without an AI call and without a template, so the answers can be stored the
 * moment they are complete.
 *
 * - `meta` and SEO from the business (name, language, tagline or description).
 * - `source` holds the answers, kept for re-generation.
 * - One page per page asked for, in the order of `PAGE_OPTIONS`, **with no
 *   sections yet**: the content is P3.3's (AI) and the default section order
 *   P3.5's (template). The header links to every page.
 * - Design tokens: the brand style (`brandToTokens`, P3.4) over the defaults,
 *   `template` is `"custom"` until a template (P3.5) is chosen.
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
}

export function starterSpec(
  answers: QuestionnaireAnswers,
  { siteId, now, updatedBy }: StarterSpecInput,
): SiteSpec {
  const checked = questionnaireAnswersSchema.parse(answers);
  const { business } = checked;
  const pages = PAGE_OPTIONS.filter((page) =>
    checked.pages.wanted.includes(page),
  );
  return siteSpecSchema.parse({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    meta: {
      id: siteId,
      name: business.name,
      language: business.language,
      status: "draft",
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
    },
    source: questionnaireSource(checked),
    design: { template: "custom", tokens: brandToTokens(checked.brand).tokens },
    pages: pages.map((page) => ({
      id: `page_${page}`,
      slug: slugOf(page),
      title: PAGE_TITLES[page],
      sections: [],
    })),
    mediaLibrary: [],
    galleries: [],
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
