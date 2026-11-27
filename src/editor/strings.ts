import type { SectionType } from "@/spec";

/**
 * Every word the editor shell shows (P4.1), in one place like the other CRM
 * screens, so a later task can translate them. English today.
 */

/** What a section type is called to the team. One entry for every type of the spec. */
export const SECTION_TYPE_LABEL: Record<SectionType, string> = {
  hero: "Top banner",
  about: "About",
  services: "Services",
  features: "Features",
  pricing: "Pricing",
  testimonials: "Testimonials",
  team: "Team",
  gallery: "Gallery",
  faq: "Questions and answers",
  contact: "Contact",
  cta: "Call to action",
  footer: "Footer",
  blogPost: "Blog post",
  custom: "Custom section",
};

export const UI = {
  title: (siteName: string) => `Editing ${siteName}`,
  skipToPreview: "Skip to the preview",
  pagesHeading: "Pages",
  pagesNav: "Pages of this site",
  noPages: "This site has no pages.",
  homePath: "Home page",
  sectionsHeading: (pageTitle: string) => `Sections on ${pageTitle}`,
  noSections: "This page has no sections yet.",
  hidden: "Hidden on the live site",
  notDrawn: "Not drawn yet",
  notDrawnHelp:
    "This type of section has no design yet, so the preview and the site leave it out.",
  sectionCount: (count: number) =>
    count === 1 ? "1 section" : `${count} sections`,
  previewHeading: "Preview",
  previewFrame: (pageTitle: string) => `Preview of the ${pageTitle} page`,
  previewHelp:
    "This is the site as visitors see it. Links and forms do nothing here.",
  pageSelected: (pageTitle: string, count: number) =>
    `${pageTitle} page selected, ${UI.sectionCount(count)}.`,
  sectionSelected: (label: string, position: number, total: number) =>
    `${label} selected, section ${position} of ${total}. It is shown in the preview.`,
  sectionSelectedNotShown: (label: string, position: number, total: number) =>
    `${label} selected, section ${position} of ${total}. It is not shown in the preview.`,

  // P4.2: the draft, reorder, add, change variant.
  notSaved:
    "Changes are not saved yet. They are lost if you leave or reload this page.",
  reorderHelp:
    "Use Move up and Move down to change the order, or drag a section by its row.",
  moveUp: "Move up",
  moveDown: "Move down",
  moveUpName: (name: string) => `Move up: ${name}`,
  moveDownName: (name: string) => `Move down: ${name}`,
  moved: (label: string, position: number, total: number) =>
    `${label} moved to position ${position} of ${total}.`,
  notMoved: (label: string, reason: string) =>
    `${label} did not move. ${reason}`,
  refusal: {
    footerLast: "A footer always stays at the end of the page.",
    unchanged: "It is already there.",
    other: "That change is not possible.",
  },
  dragging: (label: string) => `Dragging ${label}. Drop it on another section.`,
  libraryHeading: "Add a section",
  libraryHelp:
    "Adds a section with placeholder text, after the selected one. Replace the text before the site goes live.",
  addName: (label: string) => `Add ${label}`,
  addFooterTaken: "This page already has a footer.",
  added: (label: string, position: number, total: number) =>
    `${label} added at position ${position} of ${total} and selected.`,
  variantLabel: (label: string) => `Layout of ${label}`,
  variantNone: "Select a section to change its layout.",
  variantOnly: (label: string) => `${label} has one layout.`,
  variantChanged: (label: string, variant: string) =>
    `${label} layout changed to ${variant}.`,
} as const;

/** A variant id as a person reads it: `image-left` becomes `Image left`. */
export function variantName(variant: string): string {
  const words = variant.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
