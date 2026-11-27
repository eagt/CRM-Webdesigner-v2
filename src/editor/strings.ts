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

/** The label of a content field, by its key in the spec. A key not listed here is read from its name (`humanize`). */
export const FIELD_LABEL: Record<string, string> = {
  heading: "Heading",
  subheading: "Subheading",
  intro: "Introduction",
  body: "Text",
  title: "Title",
  description: "Description",
  name: "Name",
  role: "Role",
  bio: "About them",
  quote: "Quote",
  author: "Name",
  question: "Question",
  answer: "Answer",
  price: "Price",
  period: "Period",
  features: "What is included",
  highlighted: "Recommended plan",
  note: "Small print",
  tagline: "Tagline",
  copyright: "Copyright line",
  email: "Email address",
  phone: "Phone number",
  address: "Address",
  hours: "Opening hours",
  days: "Days",
  time: "Hours",
  primaryButton: "Main button",
  secondaryButton: "Second button",
  button: "Button",
  label: "Button text",
  target: "Where it goes",
  pageId: "Page",
  url: "Web address",
  anchorId: "Section anchor",
  visual: "Image or video",
  image: "Image",
  avatar: "Photo",
  video: "Video",
  photo: "Photo",
  logo: "Logo",
  formId: "Contact form",
  galleryId: "Gallery",
};

/** What one entry of a list is called, by `<section type>.<key>`. */
export const LIST_ITEM_NAME: Record<string, string> = {
  "services.items": "Service",
  "features.items": "Feature",
  "pricing.plans": "Plan",
  "pricing.features": "Feature",
  "testimonials.items": "Testimonial",
  "team.members": "Team member",
  "faq.items": "Question",
  "contact.hours": "Opening hours",
};

/** What each choice of a link's target is called, by its value. */
export const OPTION_LABEL: Record<string, string> = {
  page: "A page of this site",
  external: "A web address elsewhere",
  anchor: "A section on this page",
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

  // P4.3: the copy forms.
  form: {
    panelHeading: "Edit text",
    heading: (label: string) => `Edit ${label}`,
    selectFirst: "Select a section to edit its text.",
    nothingToEdit: (label: string) =>
      `${label} has no text to edit yet. You can still change its layout.`,
    notDrawnHere:
      "This type of section has no design yet, so changes to it do not show in the preview.",
    required: "Required",
    requiredWord: "required",
    requiredNote: "Fields marked required must be filled in.",
    item: "Item",
    atLeast: (n: number) =>
      n === 1 ? "Add at least one." : `Add at least ${n}.`,
    badEmail: "Enter an email address such as name@example.com.",
    badUrl: "Enter a web address that starts with http:// or https://.",
    problems: (n: number) =>
      n === 1
        ? "1 problem. The preview still shows the last version that was correct."
        : `${n} problems. The preview still shows the last version that was correct.`,
    fieldProblem: (label: string, message: string) =>
      `${label}: ${message} The preview still shows the last correct version.`,
    visibleLabel: "Show this section on the live site",
    visibleHelp: "The preview always shows hidden sections.",
    visibleChanged: (label: string, visible: boolean) =>
      visible
        ? `${label} will show on the live site.`
        : `${label} is hidden on the live site.`,
    reference: {
      media:
        "Images and videos are chosen in the media library, which is not built yet.",
      form: "The form is set up elsewhere.",
      gallery: "The gallery is set up elsewhere.",
    },
    referenceNone: "None chosen",
    referenceCurrent: (id: string) => `Current: ${id}`,
    choiceLabel: "Link to",
    choosePage: "Choose a page",
    add: (name: string) => `Add ${name.toLowerCase()}`,
    addAnother: (name: string) => `Add another ${name.toLowerCase()}`,
    remove: (name: string) => `Remove ${name}`,
    removeNeeded: (n: number) =>
      n === 1 ? "At least one is needed." : `At least ${n} are needed.`,
    added: (name: string) => `${name} added.`,
    removed: (name: string) => `${name} removed.`,
    entry: (name: string, position: number) => `${name} ${position}`,
  },
} as const;

/** A variant id as a person reads it: `image-left` becomes `Image left`. */
export function variantName(variant: string): string {
  const words = variant.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
