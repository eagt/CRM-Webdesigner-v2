import {
  PROOF_GALLERY_ID,
  sectionSchema,
  siteSpecSchema,
  type QuestionnaireAnswers,
  type Section,
  type SiteSpec,
} from "@/spec";
import { writtenRecord } from "./answers-update";
import {
  contactDetails,
  reviewItems,
  socialLinks,
  SLOTS,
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

/** The id of a written section: `sec_<page slug or home>_<type>`. */
export const sectionIdOf = (slug: string, type: string) =>
  `sec_${slug || "home"}_${type}`;
const idOf = sectionIdOf;

/** Contact details placed by code (from the answers, or from a scraped site). */
export interface ContactDetails {
  email?: string;
  phone?: string;
  address?: string;
  hours?: { days: string; time: string }[];
}

/**
 * The section of one slot on a page, from the written text, or `undefined`
 * when the text was not written. The id, type, variant (the plan's template's),
 * hero button target and contact details come from code; only the text from
 * `content`. Not parsed here: the caller parses the whole spec.
 */
export function slotSection(
  slug: string,
  slot: Slot,
  content: GeneratedContent,
  plan: Pick<ContentPlan, "template" | "heroButton"> &
    Partial<Pick<ContentPlan, "buttonLink" | "reviews">>,
  details: ContactDetails,
): Record<string, unknown> | undefined {
  const { variants } = plan.template;
  const base = {
    id: idOf(slug, slot),
    media: [],
    visible: true,
    anchorId: slot,
  };
  // Where a button to the contact section goes: its page, or its anchor on this page.
  const toContact =
    plan.heroButton?.kind === "page"
      ? { kind: "page", pageId: plan.heroButton.pageId }
      : { kind: "anchor", anchorId: "contact" };
  // The main button: the booking or shop link when there is one (P3.24).
  const toMain = plan.buttonLink
    ? { kind: "external", url: plan.buttonLink }
    : toContact;
  switch (slot) {
    case "hero": {
      const hero = content.hero;
      if (!hero) return undefined;
      const button =
        plan.heroButton && hero.buttonLabel
          ? { label: hero.buttonLabel, target: toMain }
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
            content: {
              heading: content.about.heading,
              body: content.about.body,
            },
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
              items: content.services.items.map((item) => ({
                title: item.title,
                description: item.description,
              })),
            },
          }
        : undefined;
    case "testimonials":
      // The heading is the AI's; every quote, name and role is the person's,
      // copied as given (P3.25a). No reviews: no section.
      return content.testimonials && plan.reviews?.length
        ? {
            ...base,
            type: "testimonials",
            variant: variants.testimonials,
            content: {
              heading: content.testimonials.heading,
              items: reviewItems(plan.reviews),
            },
          }
        : undefined;
    case "faq":
      return content.faq
        ? {
            ...base,
            type: "faq",
            variant: variants.faq,
            content: {
              heading: content.faq.heading,
              items: content.faq.items.map((item) => ({
                question: item.question,
                answer: item.answer,
              })),
            },
          }
        : undefined;
    case "cta":
      // Planned only when there is a contact section to lead to.
      return content.cta && plan.heroButton
        ? {
            ...base,
            type: "cta",
            variant: variants.cta,
            content: {
              heading: content.cta.heading,
              body: content.cta.body,
              primaryButton: {
                label: content.cta.buttonLabel,
                target: toMain,
              },
            },
          }
        : undefined;
    case "contact":
      return content.contact
        ? {
            ...base,
            type: "contact",
            variant: variants.contact,
            content: {
              heading: content.contact.heading,
              intro: content.contact.intro,
              ...details,
            },
          }
        : undefined;
  }
}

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

  const section = (slug: string, slot: Slot) =>
    slotSection(slug, slot, content, plan, details);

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

  // A gallery only when the starter holds the gallery it points at.
  const hasPhotos = starter.galleries.some((g) => g.id === PROOF_GALLERY_ID);
  const planned = new Map(plan.pages.map((page) => [page.pageId, page]));
  const pages = starter.pages.map((page) => {
    const slots = planned.get(page.id)?.slots ?? [];
    const sections = slots
      .map((slot) => section(page.slug, slot))
      .filter((s): s is Record<string, unknown> => s !== undefined);
    // The photos (P3.25b): one gallery on home, put in by code, in the
    // template's place for a gallery. The AI writes nothing for it.
    if (page.slug === "" && hasPhotos) {
      const order: readonly string[] = plan.template.sectionOrder.home;
      const rank = (type: unknown) => {
        const index = order.indexOf(String(type));
        return index === -1 ? order.length : index;
      };
      const at = sections.findIndex((s) => rank(s.type) > rank("gallery"));
      sections.splice(at === -1 ? sections.length : at, 0, {
        id: idOf(page.slug, "gallery"),
        type: "gallery",
        variant: variants.gallery,
        content: { galleryId: PROOF_GALLERY_ID },
        media: [],
        visible: true,
        anchorId: "gallery",
      });
    }
    return { ...page, sections: [...sections, footer(page.slug)] };
  });

  const spec = siteSpecSchema.parse({
    ...structuredClone(starter),
    meta: {
      ...starter.meta,
      seo: {
        ...starter.meta.seo,
        ...(content.seo ? { description: content.seo.description } : {}),
      },
    },
    source:
      starter.source.origin === "questionnaire"
        ? {
            ...starter.source,
            written: writtenRecord(
              answers,
              plan.buttonLink ? [plan.buttonLink] : undefined,
            ),
          }
        : starter.source,
    pages,
    navigation: {
      ...starter.navigation,
      footer: [
        ...starter.navigation.footer,
        ...socialLinks(answers).map(({ label, url }) => ({
          label,
          target: { kind: "external" as const, url },
        })),
      ],
    },
  });
  return { spec, warnings: [...plan.warnings] };
}

/**
 * The slot (what the AI can write) a stored section is, or `undefined` for a
 * section type the AI never writes (footer, pricing, gallery...).
 */
export function slotOf(section: Section): Slot | undefined {
  return SLOTS.find((slot) => slot === section.type);
}

/**
 * Rewrites the text of ONE stored section (P3.6) and nothing else.
 *
 * Only the text fields the AI writes are replaced (an FAQ's items are all
 * replaced; a CTA keeps its buttons' targets, its second button and visual). The id, type, variant,
 * `media`, `visible` and `anchorId` stay exactly as they are, and so does
 * every part of the content that is not AI text: a button's target, a hero's
 * visual, the contact details and form, a service's image or button. A hero
 * button keeps its target and gets the new label, and only when it already has
 * a button. The result is parsed with `sectionSchema`, so a mistake throws
 * instead of reaching the database.
 */
export function applySectionContent(
  section: Section,
  content: GeneratedContent,
): Section {
  switch (section.type) {
    case "hero": {
      const hero = content.hero;
      if (!hero) return missing(section);
      const { primaryButton, ...rest } = section.content;
      return sectionSchema.parse({
        ...section,
        content: {
          ...rest,
          heading: hero.heading,
          subheading: hero.subheading,
          ...(primaryButton
            ? {
                primaryButton: {
                  ...primaryButton,
                  label: hero.buttonLabel ?? primaryButton.label,
                },
              }
            : {}),
        },
      });
    }
    case "about": {
      const about = content.about;
      if (!about) return missing(section);
      return sectionSchema.parse({
        ...section,
        content: { ...section.content, ...about },
      });
    }
    case "services": {
      const services = content.services;
      if (!services) return missing(section);
      const old = section.content.items;
      return sectionSchema.parse({
        ...section,
        content: {
          ...section.content,
          heading: services.heading,
          intro: services.intro,
          // The same service in the same place keeps its image and button.
          items: services.items.map((item, index) => ({
            ...old[index],
            ...item,
          })),
        },
      });
    }
    case "testimonials": {
      const testimonials = content.testimonials;
      if (!testimonials) return missing(section);
      // Only the heading is new; the reviews stay as they are.
      return sectionSchema.parse({
        ...section,
        content: { ...section.content, heading: testimonials.heading },
      });
    }
    case "faq": {
      const faq = content.faq;
      if (!faq) return missing(section);
      // The questions are new, so none of the old items is kept.
      return sectionSchema.parse({
        ...section,
        content: { ...section.content, ...faq },
      });
    }
    case "cta": {
      const cta = content.cta;
      if (!cta) return missing(section);
      const { primaryButton } = section.content;
      return sectionSchema.parse({
        ...section,
        content: {
          ...section.content,
          heading: cta.heading,
          body: cta.body,
          primaryButton: { ...primaryButton, label: cta.buttonLabel },
        },
      });
    }
    case "contact": {
      const contact = content.contact;
      if (!contact) return missing(section);
      return sectionSchema.parse({
        ...section,
        content: { ...section.content, ...contact },
      });
    }
    default:
      throw new RangeError(
        `The ${section.type} section is not written by the AI`,
      );
  }
}

function missing(section: Section): never {
  throw new RangeError(`No new text was written for the ${section.type}`);
}
