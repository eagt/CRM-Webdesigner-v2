import { z } from "zod";
import type { MediaAccepts } from "./media";
import { isCuratedFamily } from "./fonts";
import { SPACING_SCALE } from "./tokens";
import {
  externalTargetSchema,
  hexColorSchema,
  idSchema,
  mediaIdSchema,
  pageTargetSchema,
} from "./primitives";

/**
 * Section schemas (brief section 5): a discriminated union on `type`.
 *
 * Every section has the same envelope (`id`, `type`, `variant`, `content`,
 * `media`, `visible`, `anchorId`). `type` picks the content schema and the
 * list of allowed variants.
 *
 * Conventions for content (on top of the rules in `schema.ts`):
 * - Text is plain text, never HTML. Paragraphs in a long text are separated by
 *   a blank line. Plain text cannot inject markup and exports unchanged.
 * - A required text is a non-empty string. An optional text is either absent or
 *   non-empty; "no text" is the missing key, never an empty string.
 * - A list that makes no sense empty (services, FAQ items...) has at least one
 *   entry. The editor adds or removes the whole section instead.
 * - A field that points at a media item, page, form or gallery holds its id.
 *   The ids are checked against the rest of the spec in `siteSpecSchema`, and
 *   every media id used in `content` must also be listed in the envelope's
 *   `media` (so `media` is a reliable index of what the section uses).
 * - Variants are closed lists. Adding a variant later is additive (no
 *   migration); renaming or removing one needs a migration (see `migrations.ts`).
 */

// ---------------------------------------------------------------------------
// A section's own look (P3.16)
// ---------------------------------------------------------------------------

/**
 * The sizes a section may give its headings and its text: steps of the site's
 * own type scale (`--text-<step>`), never a pixel value. Headings start at
 * `lg` (a heading is never as small as the body), text stops at `xl`.
 */
export const SECTION_HEADING_SIZES = ["lg", "xl", "2xl", "3xl", "4xl"] as const;
export const SECTION_BODY_SIZES = ["sm", "base", "lg", "xl"] as const;
export type SectionHeadingSize = (typeof SECTION_HEADING_SIZES)[number];
export type SectionBodySize = (typeof SECTION_BODY_SIZES)[number];

/** A font a section may use: only a family of the curated list, from Google. */
const sectionFontSchema = z.strictObject({
  family: z.string().refine(isCuratedFamily, "Choose a font from the list"),
  source: z.literal("google"),
});

/**
 * What a section changes about its own look. Every part is optional and every
 * part is a choice (a colour, a listed font, a step of the scale), so a
 * section can only look different in ways the design system allows. Absent
 * means "as the site": the section reads the site's tokens. Which of these a
 * section's design uses is up to its stylesheet; a missing style is the
 * missing key, never an empty object.
 */
export const sectionStyleSchema = z
  .strictObject({
    backgroundColor: hexColorSchema.optional(),
    textColor: hexColorSchema.optional(),
    /** The colour of buttons and links in this section (the site's primary). */
    buttonColor: hexColorSchema.optional(),
    headingFont: sectionFontSchema.optional(),
    bodyFont: sectionFontSchema.optional(),
    headingSize: z.enum(SECTION_HEADING_SIZES).optional(),
    bodySize: z.enum(SECTION_BODY_SIZES).optional(),
  })
  .refine(
    (style) => Object.keys(style).length > 0,
    "A style has at least one part; leave it out for none",
  );

export type SectionStyle = z.infer<typeof sectionStyleSchema>;

// ---------------------------------------------------------------------------
// The header's own look (X.14)
// ---------------------------------------------------------------------------

export const HEADER_TEXT_SIZES = ["sm", "base", "lg", "xl"] as const;
/** Absent is the normal height. */
export const HEADER_HEIGHTS = ["short", "tall"] as const;

/**
 * What the site's header changes about its look (`design.navbar`). As for a
 * section, every part is a choice and absent means "as the site". `width`
 * `content` lines the header's content up with the sections'; its background
 * is full width either way.
 */
export const headerStyleSchema = z
  .strictObject({
    backgroundColor: hexColorSchema.optional(),
    textColor: hexColorSchema.optional(),
    font: sectionFontSchema.optional(),
    textSize: z.enum(HEADER_TEXT_SIZES).optional(),
    height: z.enum(HEADER_HEIGHTS).optional(),
    width: z.literal("content").optional(),
  })
  .refine(
    (style) => Object.keys(style).length > 0,
    "A style has at least one part; leave it out for none",
  );
export type HeaderStyle = z.infer<typeof headerStyleSchema>;

// ---------------------------------------------------------------------------
// The look of one text, or a few words of it (P3.17)
// ---------------------------------------------------------------------------

/** The steps of the site's type scale a piece of text may take. */
export const TEXT_RUN_SIZES = [
  "sm",
  "base",
  "lg",
  "xl",
  "2xl",
  "3xl",
  "4xl",
] as const;
export type TextRunSize = (typeof TEXT_RUN_SIZES)[number];

/**
 * One styled stretch of a text: the characters `start` (included) to `end`
 * (excluded) of the string. A run that covers the whole string styles that
 * text alone. Every part is a choice, as for a section's style.
 */
export const textRunSchema = z
  .strictObject({
    start: z.number().int().min(0),
    end: z.number().int().min(1),
    color: hexColorSchema.optional(),
    font: sectionFontSchema.optional(),
    size: z.enum(TEXT_RUN_SIZES).optional(),
    bold: z.literal(true).optional(),
    /** A marker colour behind the words. */
    highlight: hexColorSchema.optional(),
  })
  .refine((run) => run.end > run.start, "A run covers at least one character")
  .refine(
    (run) =>
      run.color !== undefined ||
      run.font !== undefined ||
      run.size !== undefined ||
      run.bold !== undefined ||
      run.highlight !== undefined,
    "A run changes at least one thing; leave it out for none",
  );
export type TextRun = z.infer<typeof textRunSchema>;

/**
 * The runs of a section, by the path of the text in `content` (`heading`,
 * `items.0.title`). Runs of one text are in order and do not overlap. They are
 * offsets into the string, so a change of the text itself drops or moves them
 * (the editor does that); the renderer ignores a run that falls outside.
 */
export const textStylesSchema = z.record(
  z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)*$/, "A path of the content"),
  z
    .array(textRunSchema)
    .min(1)
    .refine(
      (runs) =>
        runs.every((run, i) => i === 0 || runs[i - 1]!.end <= run.start),
      "Runs are in order and do not overlap",
    ),
);
export type TextStyles = z.infer<typeof textStylesSchema>;

/** The least width a text box can be given, as a share of the space it sits in (X.17). */
export const TEXT_BOX_MIN_WIDTH = 20;

/**
 * The negative spaces a text can be given (X.17): steps of the spacing scale up
 * to 48, to pull a text up into the block above it or the next text closer.
 * The cap (no -64 or -96) keeps a text from being pulled away entirely.
 */
export const TEXT_BOX_NEGATIVE_SPACES = [-48, -32, -24, -16, -8, -4] as const;

/** Every space a box can have, from the most negative to the most. */
export const TEXT_BOX_SPACES: readonly number[] = [
  ...TEXT_BOX_NEGATIVE_SPACES,
  ...SPACING_SCALE,
];

const textBoxSpace = z
  .number()
  .refine(
    (px) => TEXT_BOX_SPACES.includes(px),
    "A step of the spacing scale, or a negative step down to -48",
  );

/**
 * The box of one text (X.17): its width as a share (percent, in steps of 5) of
 * the space it sits in, so it scales with the screen, and the space added above and below
 * it, in steps of the spacing scale (negative too, down to -48). Never a fixed height, so text is never
 * cut off. Every part is a choice; a box with none is left out.
 */
export const textBoxSchema = z
  .strictObject({
    width: z
      .number()
      .int()
      .min(TEXT_BOX_MIN_WIDTH)
      .max(100)
      .multipleOf(5)
      .optional(),
    above: textBoxSpace.optional(),
    below: textBoxSpace.optional(),
  })
  .refine(
    (box) =>
      box.width !== undefined ||
      box.above !== undefined ||
      box.below !== undefined,
    "A box changes at least one thing; leave it out for none",
  );
export type TextBox = z.infer<typeof textBoxSchema>;

/** The boxes of a section, by the path of the text in `content`, as `textStyles`. */
export const textBoxesSchema = z.record(
  z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)*$/, "A path of the content"),
  textBoxSchema,
);
export type TextBoxes = z.infer<typeof textBoxesSchema>;

// ---------------------------------------------------------------------------
// Shared content pieces
// ---------------------------------------------------------------------------

/** Required text: a heading, label, name or paragraph. */
const textSchema = z.string().min(1);

/** HTML id for in-page links, e.g. `pricing`. */
const anchorIdSchema = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_-]*$/,
    "Start with a letter; letters, numbers, hyphen, underscore",
  );

/** Where a button goes. Same as a navigation link, plus an in-page anchor. */
const buttonTargetSchema = z.discriminatedUnion("kind", [
  pageTargetSchema,
  externalTargetSchema,
  z.strictObject({
    kind: z.literal("anchor"),
    /** `anchorId` of a section on the same page. */
    anchorId: anchorIdSchema,
  }),
]);

const buttonSchema = z.strictObject({
  label: textSchema,
  target: buttonTargetSchema,
});

type Button = z.infer<typeof buttonSchema>;

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------

/**
 * Allowed variants per section type. P2.7 and P8.1 build the components for
 * them; the lists here are the contract between the spec and those components.
 */
export const sectionVariants = {
  hero: ["centered", "split", "background"],
  about: ["text", "image-left", "image-right"],
  services: ["grid", "list"],
  features: ["grid", "alternating"],
  pricing: ["cards", "table"],
  testimonials: ["grid", "single"],
  team: ["grid", "list"],
  gallery: ["grid", "masonry"],
  faq: ["list", "accordion"],
  contact: ["split", "stacked"],
  cta: ["banner", "card"],
  footer: ["simple", "columns"],
  /** The blog's post list (P8.4a). */
  blogPost: ["default"],
  custom: ["default"],
} as const;

// ---------------------------------------------------------------------------
// Envelope
// ---------------------------------------------------------------------------

function defineSection<
  const Type extends string,
  const Variants extends readonly [string, ...string[]],
  Content extends z.ZodType,
>(type: Type, variants: Variants, content: Content) {
  return z.strictObject({
    id: idSchema,
    type: z.literal(type),
    variant: z.enum(variants),
    content,
    /** References to `mediaLibrary` entries used by this section. */
    media: z.array(mediaIdSchema),
    visible: z.boolean(),
    anchorId: anchorIdSchema.optional(),
    /** The section's own colours, fonts and sizes (P3.16). */
    style: sectionStyleSchema.optional(),
    /** The look of single texts and words inside this section (P3.17). */
    textStyles: textStylesSchema.optional(),
    /** The width of single texts and the space around them (X.17). */
    textBoxes: textBoxesSchema.optional(),
  });
}

// ---------------------------------------------------------------------------
// The 12 core types
// ---------------------------------------------------------------------------

const heroSection = defineSection(
  "hero",
  sectionVariants.hero,
  z.strictObject({
    heading: textSchema,
    subheading: textSchema.optional(),
    primaryButton: buttonSchema.optional(),
    secondaryButton: buttonSchema.optional(),
    /** An image or a video of the media library. */
    visual: mediaIdSchema.optional(),
  }),
);

const aboutSection = defineSection(
  "about",
  sectionVariants.about,
  z.strictObject({
    heading: textSchema,
    body: textSchema,
    /** An image or a video of the media library. */
    visual: mediaIdSchema.optional(),
  }),
);

const servicesSection = defineSection(
  "services",
  sectionVariants.services,
  z.strictObject({
    heading: textSchema,
    intro: textSchema.optional(),
    items: z
      .array(
        z.strictObject({
          title: textSchema,
          description: textSchema,
          image: mediaIdSchema.optional(),
          button: buttonSchema.optional(),
        }),
      )
      .min(1),
  }),
);

const featuresSection = defineSection(
  "features",
  sectionVariants.features,
  z.strictObject({
    heading: textSchema,
    intro: textSchema.optional(),
    items: z
      .array(
        z.strictObject({
          title: textSchema,
          description: textSchema,
          image: mediaIdSchema.optional(),
        }),
      )
      .min(1),
  }),
);

const pricingSection = defineSection(
  "pricing",
  sectionVariants.pricing,
  z.strictObject({
    heading: textSchema,
    intro: textSchema.optional(),
    plans: z
      .array(
        z.strictObject({
          name: textSchema,
          /** Shown as written, so currency and wording are free: "£49", "From £49". */
          price: textSchema,
          /** e.g. "per month". */
          period: textSchema.optional(),
          description: textSchema.optional(),
          features: z.array(textSchema),
          /** Marks the recommended plan. */
          highlighted: z.boolean().optional(),
          button: buttonSchema.optional(),
        }),
      )
      .min(1),
    /** Small print under the plans, e.g. "Prices include VAT". */
    note: textSchema.optional(),
  }),
);

const testimonialsSection = defineSection(
  "testimonials",
  sectionVariants.testimonials,
  z.strictObject({
    heading: textSchema.optional(),
    items: z
      .array(
        z.strictObject({
          quote: textSchema,
          author: textSchema,
          /** e.g. "Owner, Acme Bakery". */
          role: textSchema.optional(),
          avatar: mediaIdSchema.optional(),
          /** A video testimonial (a video of the media library). */
          video: mediaIdSchema.optional(),
        }),
      )
      .min(1),
  }),
);

const teamSection = defineSection(
  "team",
  sectionVariants.team,
  z.strictObject({
    heading: textSchema,
    intro: textSchema.optional(),
    members: z
      .array(
        z.strictObject({
          name: textSchema,
          role: textSchema,
          bio: textSchema.optional(),
          photo: mediaIdSchema.optional(),
        }),
      )
      .min(1),
  }),
);

const gallerySection = defineSection(
  "gallery",
  sectionVariants.gallery,
  z.strictObject({
    heading: textSchema.optional(),
    /** An entry of the top-level `galleries[]`, which holds the images and captions. */
    galleryId: idSchema,
  }),
);

const faqSection = defineSection(
  "faq",
  sectionVariants.faq,
  z.strictObject({
    heading: textSchema,
    intro: textSchema.optional(),
    items: z
      .array(z.strictObject({ question: textSchema, answer: textSchema }))
      .min(1),
  }),
);

const contactSection = defineSection(
  "contact",
  sectionVariants.contact,
  z
    .strictObject({
      heading: textSchema,
      intro: textSchema.optional(),
      /** An entry of the top-level `forms[]` (third-party endpoint). */
      formId: idSchema.optional(),
      email: z.email().optional(),
      phone: z
        .string()
        .regex(/^\+?[0-9 ().-]{5,25}$/, "Use digits, spaces and + ( ) - . only")
        .optional(),
      /** Lines separated by a line break. */
      address: textSchema.optional(),
      hours: z
        .array(z.strictObject({ days: textSchema, time: textSchema }))
        .optional(),
    })
    .refine(
      (c) =>
        c.formId !== undefined ||
        c.email !== undefined ||
        c.phone !== undefined ||
        c.address !== undefined,
      {
        message:
          "Give a form, email, phone or address so people can get in touch",
      },
    ),
);

const ctaSection = defineSection(
  "cta",
  sectionVariants.cta,
  z.strictObject({
    heading: textSchema,
    body: textSchema.optional(),
    primaryButton: buttonSchema,
    secondaryButton: buttonSchema.optional(),
    /** An image or a video of the media library. */
    visual: mediaIdSchema.optional(),
  }),
);

/**
 * Footer links live in `navigation.footer`, not here, so there is one list to
 * edit.
 */
const footerSection = defineSection(
  "footer",
  sectionVariants.footer,
  z.strictObject({
    logo: mediaIdSchema.optional(),
    tagline: textSchema.optional(),
    copyright: textSchema,
  }),
);

// ---------------------------------------------------------------------------
// The blog (P8.4a)
// ---------------------------------------------------------------------------

/**
 * The blog's post list. The posts themselves live in `blog.posts[]`; this
 * section shows the published ones, newest first. The first page holding a
 * visible one is the blog's page, and each published post has a page under it
 * (`blogPage`, `postPageSlug` in `blog.ts`). Both keys are optional, because
 * until P8.4a the content was a placeholder that took none (`{}` is stored).
 */
const blogPostSection = defineSection(
  "blogPost",
  sectionVariants.blogPost,
  z.strictObject({
    heading: textSchema.optional(),
    intro: textSchema.optional(),
  }),
);

// ---------------------------------------------------------------------------
// Custom sections (P8.3)
// ---------------------------------------------------------------------------

/**
 * The blocks a custom section is built from: a closed set, each drawn by the
 * section's own stylesheet with the site's tokens, so a custom section can
 * only look like the rest of the site. `kind` says which block it is.
 */
const headingBlockSchema = z.strictObject({
  kind: z.literal("heading"),
  heading: textSchema,
});

/** Plain text; paragraphs are separated by a blank line. */
const textBlockSchema = z.strictObject({
  kind: z.literal("text"),
  body: textSchema,
});

/** An image of the media library, with the library's alt text. */
const imageBlockSchema = z.strictObject({
  kind: z.literal("image"),
  image: mediaIdSchema,
});

const buttonBlockSchema = z.strictObject({
  kind: z.literal("button"),
  label: textSchema,
  target: buttonTargetSchema,
});

/** The blocks a column may hold: every block but columns (one level only). */
const columnBlockSchema = z.discriminatedUnion("kind", [
  headingBlockSchema,
  textBlockSchema,
  imageBlockSchema,
  buttonBlockSchema,
]);

/** Two or three columns side by side from 768px, stacked below. */
const columnsBlockSchema = z.strictObject({
  kind: z.literal("columns"),
  columns: z
    .array(z.strictObject({ blocks: z.array(columnBlockSchema).min(1) }))
    .min(2)
    .max(3),
});

const customBlockSchema = z.discriminatedUnion("kind", [
  headingBlockSchema,
  textBlockSchema,
  imageBlockSchema,
  buttonBlockSchema,
  columnsBlockSchema,
]);

export type CustomBlock = z.infer<typeof customBlockSchema>;
export type ColumnBlock = z.infer<typeof columnBlockSchema>;

/**
 * `blocks` may be empty: until P8.3 the placeholder accepted only `[]`, so a
 * stored custom section has no blocks, and it must stay valid (additive).
 */
const customSection = defineSection(
  "custom",
  sectionVariants.custom,
  z.strictObject({ blocks: z.array(customBlockSchema) }),
);

// ---------------------------------------------------------------------------
// The union
// ---------------------------------------------------------------------------

export const sectionSchema = z.discriminatedUnion("type", [
  heroSection,
  aboutSection,
  servicesSection,
  featuresSection,
  pricingSection,
  testimonialsSection,
  teamSection,
  gallerySection,
  faqSection,
  contactSection,
  ctaSection,
  footerSection,
  blogPostSection,
  customSection,
]);

/** One section, as stored in `pages[].sections[]`. */
export type Section = z.infer<typeof sectionSchema>;

/** `"hero" | "about" | ...` */
export type SectionType = Section["type"];

/** The section with a given type, e.g. `SectionOf<"hero">`. */
export type SectionOf<T extends SectionType> = Extract<Section, { type: T }>;

/** Every section type, in the order of the brief. */
export const sectionTypes = sectionSchema.options.map(
  (option) => option.shape.type.value,
) as readonly SectionType[];

// ---------------------------------------------------------------------------
// References out of a section's content
// ---------------------------------------------------------------------------

/** Something a section's content points at, to be checked against the spec. */
export type SectionRef = {
  kind: "media" | "page" | "form" | "gallery";
  id: string;
  /** For `media` refs: the kind of media the field accepts. */
  accepts?: MediaAccepts;
  /** Path to the field, relative to the section, e.g. `["content", "image"]`. */
  path: (string | number)[];
};

/**
 * Every media, page, form and gallery id used in a section's `content`.
 * `siteSpecSchema` checks that they exist (and that media ids are listed in
 * `section.media`). Renderers and the editor can reuse it, for example to find
 * where a media item is used.
 */
export function sectionRefs(section: Section): SectionRef[] {
  const refs: SectionRef[] = [];
  const add = (
    kind: SectionRef["kind"],
    id: string | undefined,
    ...path: (string | number)[]
  ) => {
    if (id !== undefined) refs.push({ kind, id, path: ["content", ...path] });
  };
  /** A media field. Most take an image only; `visual` and galleries take either. */
  const media = (
    id: string | undefined,
    accepts: MediaAccepts,
    ...path: (string | number)[]
  ) => {
    if (id !== undefined)
      refs.push({ kind: "media", id, accepts, path: ["content", ...path] });
  };
  const button = (b: Button | undefined, ...path: (string | number)[]) => {
    if (b?.target.kind === "page")
      add("page", b.target.pageId, ...path, "target", "pageId");
  };

  const blockRefs = (block: ColumnBlock, ...path: (string | number)[]) => {
    if (block.kind === "image") media(block.image, "image", ...path, "image");
    if (block.kind === "button") button(block, ...path);
  };

  switch (section.type) {
    case "hero": {
      const c = section.content;
      media(c.visual, "any", "visual");
      button(c.primaryButton, "primaryButton");
      button(c.secondaryButton, "secondaryButton");
      break;
    }
    case "about":
      media(section.content.visual, "any", "visual");
      break;
    case "services":
      section.content.items.forEach((item, i) => {
        media(item.image, "image", "items", i, "image");
        button(item.button, "items", i, "button");
      });
      break;
    case "features":
      section.content.items.forEach((item, i) =>
        media(item.image, "image", "items", i, "image"),
      );
      break;
    case "pricing":
      section.content.plans.forEach((plan, i) =>
        button(plan.button, "plans", i, "button"),
      );
      break;
    case "testimonials":
      section.content.items.forEach((item, i) => {
        media(item.avatar, "image", "items", i, "avatar");
        media(item.video, "video", "items", i, "video");
      });
      break;
    case "team":
      section.content.members.forEach((member, i) =>
        media(member.photo, "image", "members", i, "photo"),
      );
      break;
    case "gallery":
      add("gallery", section.content.galleryId, "galleryId");
      break;
    case "contact":
      add("form", section.content.formId, "formId");
      break;
    case "cta": {
      const c = section.content;
      media(c.visual, "any", "visual");
      button(c.primaryButton, "primaryButton");
      button(c.secondaryButton, "secondaryButton");
      break;
    }
    case "footer":
      media(section.content.logo, "image", "logo");
      break;
    case "custom":
      section.content.blocks.forEach((block, i) => {
        if (block.kind === "columns") {
          block.columns.forEach((column, c) =>
            column.blocks.forEach((inner, j) =>
              blockRefs(inner, "blocks", i, "columns", c, "blocks", j),
            ),
          );
        } else {
          blockRefs(block, "blocks", i);
        }
      });
      break;
    case "faq":
    case "blogPost":
      break;
    default: {
      // Compile error here means a section type was added without its refs.
      const unhandled: never = section;
      return unhandled;
    }
  }
  return refs;
}
