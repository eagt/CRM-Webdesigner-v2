import type { SectionType } from "@/spec";
import { at, validSpec, type Json } from "./helpers";

/**
 * One valid section of each type, written to use as much of the type's content
 * as possible. They point at what the valid fixture already holds
 * (`media_hero`, `gal_bread`, `form_contact`, `page_home`).
 *
 * These are test examples for P1.2. The full fixture set is P1.8.
 */
const link = { kind: "page", pageId: "page_home" };

function section(
  type: SectionType,
  variant: string,
  content: Json,
  media: string[] = [],
): Json {
  return {
    id: `sec_${type}`,
    type,
    variant,
    content,
    media,
    visible: true,
    anchorId: type,
  };
}

export const exampleSections: Record<SectionType, Json> = {
  hero: section(
    "hero",
    "split",
    {
      heading: "Fresh bread, every morning",
      subheading: "Baked on site from 5am.",
      primaryButton: { label: "See the menu", target: link },
      secondaryButton: {
        label: "Find us",
        target: { kind: "anchor", anchorId: "contact" },
      },
      visual: "media_hero",
    },
    ["media_hero"],
  ),
  about: section(
    "about",
    "image-left",
    {
      heading: "Our story",
      body: "We opened in 2012.\n\nEverything is made by hand.",
      visual: "media_hero",
    },
    ["media_hero"],
  ),
  services: section(
    "services",
    "grid",
    {
      heading: "What we bake",
      intro: "Something for every table.",
      items: [
        {
          title: "Bread",
          description: "Sourdough, rye and spelt.",
          image: "media_hero",
          button: { label: "Order", target: link },
        },
        { title: "Pastries", description: "Croissants and danishes." },
      ],
    },
    ["media_hero"],
  ),
  features: section(
    "features",
    "alternating",
    {
      heading: "Why Acme",
      intro: "Three reasons.",
      items: [
        {
          title: "Local flour",
          description: "Milled 10 miles away.",
          image: "media_hero",
        },
        { title: "Slow dough", description: "Proved for 24 hours." },
      ],
    },
    ["media_hero"],
  ),
  pricing: section("pricing", "cards", {
    heading: "Subscriptions",
    intro: "Bread, delivered.",
    plans: [
      {
        name: "Weekly",
        price: "£12",
        period: "per week",
        description: "One loaf a week.",
        features: ["One loaf", "Free delivery"],
        highlighted: true,
        button: { label: "Subscribe", target: link },
      },
      { name: "Daily", price: "From £60", features: [] },
    ],
    note: "Prices include VAT.",
  }),
  testimonials: section(
    "testimonials",
    "grid",
    {
      heading: "Kind words",
      items: [
        {
          quote: "The best loaf in town.",
          author: "Sam Jones",
          role: "Regular",
          avatar: "media_hero",
          video: "media_clip",
        },
        { quote: "Worth the queue.", author: "Priya Patel" },
      ],
    },
    ["media_hero", "media_clip"],
  ),
  team: section(
    "team",
    "grid",
    {
      heading: "The bakers",
      intro: "Meet the team.",
      members: [
        {
          name: "Ana Silva",
          role: "Head baker",
          bio: "Twenty years at the oven.",
          photo: "media_hero",
        },
        { name: "Tom Reed", role: "Front of house" },
      ],
    },
    ["media_hero"],
  ),
  gallery: section("gallery", "masonry", {
    heading: "From the oven",
    galleryId: "gal_bread",
  }),
  faq: section("faq", "accordion", {
    heading: "Questions",
    intro: "The usual ones.",
    items: [
      { question: "Do you deliver?", answer: "Yes, within 5 miles." },
      { question: "Is it vegan?", answer: "Most of the bread is." },
    ],
  }),
  contact: section("contact", "split", {
    heading: "Say hello",
    intro: "We reply within a day.",
    formId: "form_contact",
    email: "hello@acme.example",
    phone: "+44 20 7946 0000",
    address: "1 High Street\nLondon",
    hours: [{ days: "Mon to Fri", time: "7am to 5pm" }],
  }),
  cta: section(
    "cta",
    "banner",
    {
      heading: "Order for tomorrow",
      body: "Pre-order before 6pm.",
      primaryButton: { label: "Order now", target: link },
      secondaryButton: {
        label: "Read more",
        target: { kind: "external", url: "https://example.com/more" },
      },
      visual: "media_hero",
    },
    ["media_hero"],
  ),
  footer: section(
    "footer",
    "columns",
    {
      logo: "media_hero",
      tagline: "Bread, made properly.",
      copyright: "© 2026 Acme Bakery",
    },
    ["media_hero"],
  ),
  blogPost: section("blogPost", "default", {
    heading: "From the bakery",
    intro: "News, recipes and the odd disaster.",
  }),
  custom: section(
    "custom",
    "default",
    {
      blocks: [
        { kind: "heading", heading: "Our kitchen" },
        {
          kind: "text",
          body: "Everything is baked here.\n\nNothing is frozen.",
        },
        { kind: "image", image: "media_hero" },
        { kind: "button", label: "See the menu", target: link },
        {
          kind: "columns",
          columns: [
            {
              blocks: [
                { kind: "heading", heading: "Mornings" },
                { kind: "text", body: "Bread from 7am." },
              ],
            },
            {
              blocks: [
                { kind: "image", image: "media_hero" },
                {
                  kind: "button",
                  label: "Book a table",
                  target: { kind: "page", pageId: "page_home" },
                },
              ],
            },
          ],
        },
      ],
    },
    ["media_hero"],
  ),
};

/** A video of the media library, used by the examples. */
export function clip(): Json {
  return {
    id: "media_clip",
    kind: "video",
    source: { type: "upload", url: "/media/clip.mp4", mimeType: "video/mp4" },
    title: "Baker shaping a loaf",
  };
}

/** A copy of the example for `type`, ready to be edited by a test. */
export function example(type: SectionType): Json {
  return structuredClone(exampleSections[type]);
}

/** The valid fixture with its only section replaced by `section`. */
export function specWithSection(section: Json): Json {
  const spec = validSpec();
  (spec.mediaLibrary as Json[]).push(clip());
  at(spec, "pages", 0).sections = [section];
  return spec;
}
