import { z } from "zod";
import {
  DEFAULT_TEMPLATE,
  orderSections,
  templateForAnswers,
  mainButtonLink,
  type PageOption,
  type QuestionnaireAnswers,
  type Review,
  type SiteTemplate,
} from "@/spec";

/**
 * What the AI is asked to write, and the rules its answer must meet (P3.3).
 *
 * The AI writes TEXT only, for a fixed set of "slots". Which sections exist,
 * on which page, with which variant, button target and contact details is
 * decided here in code (`planContent`, and `applyContent` in `apply.ts`), so
 * the model cannot invent a page, a link or a phone number, and the result is
 * always a valid spec. Which slots exist is decided here from the answers; the
 * order they go in and the variant of each belong to the template (P3.5).
 */

/** A piece of the site the AI writes text for. */
export const SLOTS = [
  "hero",
  "about",
  "services",
  "testimonials",
  "faq",
  "cta",
  "contact",
] as const;
export type Slot = (typeof SLOTS)[number];

/** The longest each text may be. Also told to the model. */
export const TEXT_LIMITS = {
  heading: 80,
  subheading: 200,
  buttonLabel: 30,
  paragraph: 1200,
  intro: 240,
  itemTitle: 60,
  itemDescription: 240,
  seoDescription: 160,
  question: 120,
  answer: 400,
  price: 40,
} as const;

/**
 * How many FAQ items the AI writes (P8.6a). At least two, so the section is
 * worth having; at most five, because every answer must come from the
 * questionnaire and a short questionnaire does not answer more.
 */
export const FAQ_ITEMS = { min: 2, max: 5 } as const;

/** Where a slot goes: the page it is on, in order. */
export interface PlannedPage<S extends string = Slot> {
  pageId: string;
  slug: string;
  slots: S[];
}

/** `S`: the slots of the path (the URL path has more, P8.6b). */
export interface ContentPlan<S extends string = Slot> {
  /** The template the plan follows: its section order is applied here, its variants in `applyContent`. */
  template: SiteTemplate;
  pages: PlannedPage<S>[];
  /** The slots the AI must write, each once. */
  slots: S[];
  /** Where the hero button leads, or `null` when there is no contact section. */
  heroButton: { kind: "page"; pageId: string } | { kind: "anchor" } | null;
  /**
   * The `https` link the hero and call-to-action buttons open instead of the
   * contact section (P3.24), or `null`/absent. Put in by code: it is never sent
   * to the AI.
   */
  buttonLink?: string | null;
  /**
   * The customer reviews of the answers (P3.25a), put in the testimonials
   * section by code, word for word. The AI writes only that section's heading
   * and never sees a review. Absent or empty: no section.
   */
  reviews?: readonly Review[];
  /** Things worth telling the person (a page that stays empty, for example). */
  warnings: string[];
  /** Whether the answer also holds `seo.description`. False when one section is rewritten (P3.6). */
  writeSeo: boolean;
}

/** The details the contact section can show, taken from the answers (never written by the AI). */
export function contactDetails(answers: QuestionnaireAnswers): {
  email?: string;
  phone?: string;
  address?: string;
  hours?: { days: string; time: string }[];
} {
  const { email, phone, location, address, hours } = answers.business;
  return {
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(address || location ? { address: address || location } : {}),
    ...(hours
      ? {
          hours: hours
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
              const index = line.search(/(?<!\d):/);
              return index > 0 && line.slice(index + 1).trim()
                ? {
                    days: line.slice(0, index).trim(),
                    time: line.slice(index + 1).trim(),
                  }
                : { days: "Hours", time: line };
            }),
        }
      : {}),
  };
}

/**
 * The social links of the answers, in the order the footer shows them. `slot`
 * names which answer a link came from, so a renamed or changed link is still the
 * same one. Put in by code: never sent to the AI.
 */
export function socialLinks(
  answers: QuestionnaireAnswers,
): { slot: "facebook" | "instagram" | "other"; label: string; url: string }[] {
  const { facebook, instagram, otherSocialLabel, otherSocialLink } =
    answers.business;
  return [
    ...(facebook
      ? [{ slot: "facebook" as const, label: "Facebook", url: facebook }]
      : []),
    ...(instagram
      ? [{ slot: "instagram" as const, label: "Instagram", url: instagram }]
      : []),
    ...(otherSocialLink
      ? [
          {
            slot: "other" as const,
            label: otherSocialLabel ?? "Social media",
            url: otherSocialLink,
          },
        ]
      : []),
  ];
}

/** The reviews of the answers as testimonial items, word for word (P3.25a). */
export function reviewItems(reviews: readonly Review[]) {
  return reviews.map(({ quote, name, role }) => ({
    quote,
    author: name,
    ...(role ? { role } : {}),
  }));
}

const pageIdOf = (page: string) => `page_${page}`;

/**
 * The plan: home has the hero; about, services and contact go on their own page
 * when it was asked for and on the home page when it was not (a one-page
 * site). Contact is left out when there is nothing to show in it. The FAQ is
 * always on home (P8.6a). A call to action (CTA) is on home only when contact
 * has its own page: its button leads there, and on a one-page site the contact
 * section itself follows, so a CTA would only repeat it. The slots of each
 * page are put in the template's section order for that kind of page
 * (`DEFAULT_TEMPLATE` when none is given).
 */
export function planContent(
  answers: QuestionnaireAnswers,
  template: SiteTemplate = templateForAnswers(answers),
): ContentPlan {
  const wanted = new Set(answers.pages.wanted);
  const details = contactDetails(answers);
  const hasContact = Boolean(details.email || details.phone || details.address);
  const warnings: string[] = [];

  const home: PlannedPage = {
    pageId: pageIdOf("home"),
    slug: "",
    slots: ["hero"],
  };
  const pages: PlannedPage[] = [home];

  for (const slot of ["about", "services", "contact"] as const) {
    if (slot === "contact" && !hasContact) {
      if (wanted.has("contact")) {
        warnings.push(
          "The contact page has no section: no email, phone or location was given.",
        );
      }
      continue;
    }
    if (wanted.has(slot)) {
      pages.push({ pageId: pageIdOf(slot), slug: slot, slots: [slot] });
    } else {
      home.slots.push(slot);
    }
  }

  const reviews = answers.proof?.reviews ?? [];
  // On home, in the template's place for it; never on the other pages.
  if (reviews.length > 0) home.slots.push("testimonials");

  const contactPage = pages.find((page) => page.slots.includes("contact"));
  home.slots.push("faq");
  if (contactPage && contactPage !== home) home.slots.push("cta");

  for (const page of pages) {
    const kind: PageOption =
      page.slug === "" ? "home" : (page.slug as PageOption);
    page.slots = orderSections(template, kind, page.slots);
  }

  const slots = pages.flatMap((page) => page.slots);
  const heroButton = !contactPage
    ? null
    : contactPage === home
      ? ({ kind: "anchor" } as const)
      : ({ kind: "page", pageId: contactPage.pageId } as const);
  // A link needs a button to carry it: with no contact section there is none.
  const buttonLink = heroButton ? mainButtonLink(answers) : null;
  return {
    template,
    pages,
    slots,
    heroButton,
    buttonLink,
    ...(reviews.length > 0 ? { reviews } : {}),
    warnings,
    writeSeo: true,
  };
}

/**
 * The plan for rewriting ONE section of a stored site (P3.6): a single slot,
 * no `seo.description`, no pages (nothing is placed; the caller merges the text
 * into the section it already has, `applySectionContent`). The hero asks for a
 * button label only when the stored hero has a button (`heroButton`), because
 * the label is the only part of a button the AI may change. A CTA always has a
 * button, so its label is always asked for.
 */
export function planSection(
  slot: Slot,
  options: { template?: SiteTemplate; heroButton?: boolean } = {},
): ContentPlan {
  return {
    template: options.template ?? DEFAULT_TEMPLATE,
    pages: [],
    slots: [slot],
    heroButton:
      slot === "hero" && options.heroButton ? { kind: "anchor" } : null,
    warnings: [],
    writeSeo: false,
  };
}

// ---------------------------------------------------------------------------
// The shape of the answer
// ---------------------------------------------------------------------------

/**
 * Plain text: non-empty, trimmed, no HTML tags (the spec stores plain text and
 * the renderer escapes it, but markup from a model is a sign it ignored the
 * instructions, so it is sent back for repair), at most `max` characters.
 */
export const plainText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/<\/?[a-z][^>]*>/i.test(value), {
      message: "Use plain text: no HTML tags",
    });

const text = plainText;

/**
 * What a page can try to smuggle into text that is shown on the new site
 * (X.3g): addresses, Markdown links, email addresses, phone numbers, markup
 * (also written as entities, or as a comment) and characters that hide or
 * reorder text. Links, contact details and pictures are added by code, never
 * by the model, so none of these belongs in written text.
 */
const SMUGGLED: Array<[RegExp, string]> = [
  [
    /(?:\b[a-z][a-z0-9+.-]*:\/\/|\b(?:www\.|mailto:|tel:|javascript:|data:|vbscript:|file:))/i,
    "Write no links or addresses",
  ],
  [
    /\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|uk|info|biz|xyz|app|dev|me|us|eu|ru|cn|top|site|online|shop|ly|gl|cc|tk)\b(?:\/|\b)/i,
    "Write no web addresses",
  ],
  [/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/\S/i, "Write no web addresses"],
  [/\]\(/, "Write no Markdown links"],
  [/[^\s@]+@[^\s@]+\.[a-z]{2,}/i, "Write no email addresses"],
  [
    /(?:\+\s?\d[\d\s().-]{5,}\d|\b\d(?:[\s().-]?\d){8,}\b)/,
    "Write no phone numbers",
  ],
  [
    /<\/?[a-z!?\d]|&(?:lt|gt|quot|apos);|&#x?0*(?:60|62|3c|3e);/i,
    "Use plain text: no HTML tags or entities",
  ],
  [
    // Control characters (but not tab or line breaks), zero-width and
    // bidirectional-override characters.
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/,
    "Use no hidden or control characters",
  ],
];

/**
 * `plainText` for text a scraped page influenced (X.3g): also refuses what
 * `SMUGGLED` lists, so a hostile page cannot get a link, a contact detail or
 * markup into the spec through the model.
 */
export const scrapedText = (max: number) =>
  SMUGGLED.reduce<z.ZodType<string>>(
    (schema, [pattern, message]) =>
      schema.refine((value) => !pattern.test(value), { message }),
    plainText(max),
  ) as z.ZodType<string>;

export const seoSchema = z.strictObject({
  description: text(TEXT_LIMITS.seoDescription),
});

/** The FAQ and the CTA (P8.6a): the same shape for the questionnaire and the URL path. */
export const faqAndCtaShapes = {
  faq: z.strictObject({
    heading: text(TEXT_LIMITS.heading),
    items: z
      .array(
        z.strictObject({
          question: text(TEXT_LIMITS.question),
          answer: text(TEXT_LIMITS.answer),
        }),
      )
      .min(FAQ_ITEMS.min, `Write at least ${FAQ_ITEMS.min} questions`)
      .max(FAQ_ITEMS.max, `Write at most ${FAQ_ITEMS.max} questions`),
  }),
  cta: z.strictObject({
    heading: text(TEXT_LIMITS.heading),
    body: text(TEXT_LIMITS.intro),
    buttonLabel: text(TEXT_LIMITS.buttonLabel),
  }),
} as const;

/**
 * The schema of the answer for a plan: one key per slot to write, plus `seo`.
 * `heroButtonLabel` is asked for only when the hero has a button to point at.
 * The services list must have as many items as the person gave, in order.
 */
export function generatedContentSchema(
  plan: ContentPlan,
  answers: QuestionnaireAnswers,
): GeneratedContentSchema {
  const count = answers.services.items.length;
  const shapes = {
    hero: z.strictObject({
      heading: text(TEXT_LIMITS.heading),
      subheading: text(TEXT_LIMITS.subheading),
      ...(plan.heroButton
        ? { buttonLabel: text(TEXT_LIMITS.buttonLabel) }
        : {}),
    }),
    about: z.strictObject({
      heading: text(TEXT_LIMITS.heading),
      body: text(TEXT_LIMITS.paragraph),
    }),
    services: z.strictObject({
      heading: text(TEXT_LIMITS.heading),
      intro: text(TEXT_LIMITS.intro),
      items: z
        .array(
          z.strictObject({
            title: text(TEXT_LIMITS.itemTitle),
            description: text(TEXT_LIMITS.itemDescription),
          }),
        )
        .length(
          count,
          `Write exactly ${count} service items, in the order given`,
        ),
    }),
    contact: z.strictObject({
      heading: text(TEXT_LIMITS.heading),
      intro: text(TEXT_LIMITS.intro),
    }),
    // The heading only: the reviews are the person's, put in by code (P3.25a).
    testimonials: z.strictObject({ heading: text(TEXT_LIMITS.heading) }),
    ...faqAndCtaShapes,
  } as const;

  const wanted = Object.fromEntries(
    plan.slots.map((slot) => [slot, shapes[slot]]),
  ) as Partial<typeof shapes>;
  // The keys depend on the plan, so TypeScript cannot see them: the type is
  // declared (`GeneratedContent`) and the tests check that they agree.
  return z.strictObject({
    ...(plan.writeSeo ? { seo: seoSchema } : {}),
    ...wanted,
  }) as unknown as GeneratedContentSchema;
}

/** The schema of an answer: parses to `GeneratedContent`; `shape` lists the keys asked for. */
export type GeneratedContentSchema = z.ZodType<GeneratedContent> & {
  shape: Record<string, z.ZodObject<z.ZodRawShape>>;
};

export type GeneratedContent = {
  /** Absent when one section is rewritten (`planSection`). */
  seo?: { description: string };
  hero?: { heading: string; subheading: string; buttonLabel?: string };
  about?: { heading: string; body: string };
  services?: {
    heading: string;
    intro: string;
    items: { title: string; description: string }[];
  };
  contact?: { heading: string; intro: string };
  testimonials?: { heading: string };
  faq?: { heading: string; items: { question: string; answer: string }[] };
  cta?: { heading: string; body: string; buttonLabel: string };
};
