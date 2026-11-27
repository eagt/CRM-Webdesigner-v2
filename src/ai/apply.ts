import {
  siteSpecSchema,
  type QuestionnaireAnswers,
  type SiteSpec,
} from "@/spec";
import {
  contactDetails,
  type ContentPlan,
  type GeneratedContent,
  type Slot,
} from "./content";

/**
 * Puts the AI's text into the starter spec (P3.3). Pure: no API, no clock (the
 * year of the copyright line comes from `starter.meta.updatedAt`).
 *
 * Everything that is not prose comes from code, the template or the answers:
 * the section ids and types, the variants (the template's, P3.5), the button
 * target, the contact details, the copyright line. The order of the sections is
 * the plan's, which follows the template.
 * The result is parsed with `siteSpecSchema`, so a mistake here throws instead
 * of reaching the database.
 */

const idOf = (slug: string, type: string) => `sec_${slug || "home"}_${type}`;

export function applyContent(
  starter: SiteSpec,
  answers: QuestionnaireAnswers,
  generated: { content: GeneratedContent; plan: ContentPlan },
): { spec: SiteSpec; warnings: string[] } {
  const { content, plan } = generated;
  const { variants } = plan.template;
  const details = contactDetails(answers);
  const year = new Date(starter.meta.updatedAt).getUTCFullYear();
  const name = answers.business.name;

  const section = (
    slug: string,
    slot: Slot,
  ): Record<string, unknown> | undefined => {
    const base = {
      id: idOf(slug, slot),
      media: [],
      visible: true,
      anchorId: slot,
    };
    switch (slot) {
      case "hero": {
        const hero = content.hero;
        if (!hero) return undefined;
        const button =
          plan.heroButton && hero.buttonLabel
            ? {
                label: hero.buttonLabel,
                target:
                  plan.heroButton.kind === "page"
                    ? { kind: "page", pageId: plan.heroButton.pageId }
                    : { kind: "anchor", anchorId: "contact" },
              }
            : undefined;
        return {
          ...base,
          type: "hero",
          variant: variants.hero,
          content: {
            heading: hero.heading,
            subheading: hero.subheading,
            ...(button ? { primaryButton: button } : {}),
          },
        };
      }
      case "about":
        return content.about
          ? {
              ...base,
              type: "about",
              variant: variants.about,
              content: { ...content.about },
            }
          : undefined;
      case "services":
        return content.services
          ? {
              ...base,
              type: "services",
              variant: variants.services,
              content: {
                heading: content.services.heading,
                intro: content.services.intro,
                items: content.services.items.map((item) => ({ ...item })),
              },
            }
          : undefined;
      case "contact":
        return content.contact
          ? {
              ...base,
              type: "contact",
              variant: variants.contact,
              content: { ...content.contact, ...details },
            }
          : undefined;
    }
  };

  const footer = (slug: string) => ({
    id: idOf(slug, "footer"),
    type: "footer",
    variant: variants.footer,
    content: {
      ...(answers.business.tagline
        ? { tagline: answers.business.tagline }
        : {}),
      copyright: `© ${year} ${name}`,
    },
    media: [],
    visible: true,
  });

  const planned = new Map(plan.pages.map((page) => [page.pageId, page]));
  const pages = starter.pages.map((page) => {
    const slots = planned.get(page.id)?.slots ?? [];
    const sections = slots
      .map((slot) => section(page.slug, slot))
      .filter((s): s is Record<string, unknown> => s !== undefined);
    return { ...page, sections: [...sections, footer(page.slug)] };
  });

  const spec = siteSpecSchema.parse({
    ...structuredClone(starter),
    meta: {
      ...starter.meta,
      seo: { ...starter.meta.seo, description: content.seo.description },
    },
    pages,
  });
  return { spec, warnings: [...plan.warnings] };
}
