import { implementedSectionTypes } from "@/sections";
import type { Section } from "@/spec";

/**
 * The section library (P4.2): the types the team can add, and the content a
 * new section starts with. Only types that have a component are offered
 * (`implementedSectionTypes`); the record below is keyed by exactly those, so
 * a type that gains a component (P8.1) fails to compile until it has a
 * starter here.
 *
 * The content is schema-valid placeholder text in English, for the team to
 * replace (P4.3 gives the forms). No media is referenced: the media library
 * is P4.4.
 */
export type LibraryType = (typeof implementedSectionTypes)[number];

export const LIBRARY_TYPES: readonly LibraryType[] = implementedSectionTypes;

/** `galleryId`: the new, empty gallery a gallery section points at (P8.2). */
type Starter = (
  siteName: string,
  galleryId: string,
) => Pick<Section, "content">["content"];

const STARTERS: Record<LibraryType, Starter> = {
  hero: () => ({
    heading: "Your main heading",
    subheading: "Say in one sentence what you offer.",
  }),
  about: () => ({
    heading: "About us",
    body: "Tell visitors who you are and what you stand for.",
  }),
  services: () => ({
    heading: "Our services",
    items: [
      {
        title: "First service",
        description: "Describe what it is and who it is for.",
      },
    ],
  }),
  features: () => ({
    heading: "Why choose us",
    items: [
      {
        title: "First feature",
        description: "Say what it does for the people who use it.",
      },
    ],
  }),
  testimonials: () => ({
    heading: "What people say",
    items: [
      {
        quote: "Add a few words a happy customer said about you.",
        author: "Their name",
      },
    ],
  }),
  faq: () => ({
    heading: "Questions and answers",
    items: [
      {
        question: "Write a question people often ask?",
        answer: "Answer it in a sentence or two.",
      },
    ],
  }),
  pricing: () => ({
    heading: "Prices",
    plans: [
      {
        name: "First plan",
        price: "£0",
        features: ["Say what is included"],
      },
    ],
  }),
  team: () => ({
    heading: "Our team",
    members: [{ name: "Their name", role: "What they do" }],
  }),
  gallery: (_siteName, galleryId) => ({ heading: "Gallery", galleryId }),
  cta: () => ({
    heading: "Ready to start?",
    primaryButton: {
      label: "Get in Touch",
      target: { kind: "anchor", anchorId: "contact" },
    },
  }),
  custom: () => ({
    blocks: [
      { kind: "heading", heading: "A section of your own" },
      {
        kind: "text",
        body: "Build it from headings, text, images, buttons and columns.",
      },
    ],
  }),
  // The blog's post list (P8.4a): it shows the published posts by itself.
  blogPost: () => ({ heading: "Latest posts" }),
  contact: () => ({
    heading: "Get in touch",
    address: "Add your address here.",
  }),
  footer: (siteName) => ({ copyright: `© ${siteName}` }),
};

/** Whether `type` is one the library offers. */
export function isLibraryType(type: string): type is LibraryType {
  return (LIBRARY_TYPES as readonly string[]).includes(type);
}

/**
 * A new section of `type` in its first variant, visible, with the starter
 * content. The caller checks the result against the spec schema.
 */
export function starterSection(
  type: LibraryType,
  id: string,
  variant: string,
  siteName: string,
  galleryId = "",
): unknown {
  return {
    id,
    type,
    variant,
    content: STARTERS[type](siteName, galleryId),
    media: [],
    visible: true,
  };
}
