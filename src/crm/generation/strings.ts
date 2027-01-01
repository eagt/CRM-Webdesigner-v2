import type { RewriteSummary } from "@/ai/carry-over";
import type { SectionType } from "@/spec";
import type { FailureCode, GenerationRequest } from "./types";

/**
 * Every word the generation screen shows, and the change summaries it writes
 * into the version history (P3.6). Plain words for the person, no codes and no
 * technical terms; change them here only. (The plan's own warnings come from
 * `src/ai` already as plain sentences and are shown as they are.)
 */

const UI_REWRITE = "Write Again";

export const UI = {
  /** The heading of the idle panel stays what the completed questionnaire said. */
  readyTitle: "Your answers are complete",
  readyBody:
    "Next the AI writes the text of your site from your answers. This usually takes under a minute. Your answers are saved first, so nothing you typed is lost if it fails.",
  start: "Write My Site",
  editAnswers: "Edit Answers",
  openEditor: "Open the Editor",
  /** The panel after the answers were saved, before any text is written (P3.15). */
  savedBody:
    "Your answers are saved in this company, so you can come back to them later. Next the AI can write the text of your site. This usually takes under a minute.",

  workingStatus: {
    save: "Saving your answers…",
    write: "Writing your site…",
    create: "Writing your site…",
    all: "Writing the whole site again…",
    section: "Writing this section again…",
    footer: "Updating the footer links…",
    reviews: "Updating the customer reviews…",
    photos: "Updating the photos…",
  } satisfies Record<GenerationRequest["kind"], string>,
  workingHint:
    "Please keep this page open. It can take up to a minute, and nothing is lost if you wait.",
  workingLong:
    "This is taking longer than usual. It is still working; if it fails you can try again.",

  errorTitle: "The site could not be written",
  answersSaved:
    "Your answers are saved, so trying again does not need them typed again.",
  tryAgain: "Try Again",
  useLatest: "Show the Latest Version",
  backToSite: "Back to the Site",

  doneTitle: {
    latest: "The latest version of the site",
    save: "Your answers are saved",
    write: "Your site is written and saved",
    create: "Your site is written and saved",
    all: "The whole site was written again",
    section: "The section was written again",
    footer: "The footer links are up to date",
    reviews: "The customer reviews are up to date",
    photos: "The photos are up to date",
  } satisfies Record<GenerationRequest["kind"] | "latest", string>,
  doneVersion: (version: number) => `Saved as version ${version}.`,
  doneHistory:
    "Earlier versions are kept in the history, so you can go back to them.",
  warningsTitle: "Worth knowing",
  sectionsTitle: "Write one section again",
  sectionsHint:
    "Only the text of that section changes. Its pictures, layout and visibility stay as they are.",
  footerTitle: "Update the footer links",
  footerHint:
    "Puts the Facebook, Instagram and other social links from your answers in the footer menu: added, changed or removed. No AI is used. Links your team added or changed are kept.",
  footerButton: "Update Footer Links",
  footerUpToDate: "The footer links already match your answers.",
  reviewsTitle: "Update the customer reviews",
  reviewsHint:
    "Puts the customer reviews from your answers in the reviews section, word for word: added, changed or removed. No AI is used. A review your team changed, or a section your team made or deleted, is kept.",
  reviewsButton: "Update Customer Reviews",
  reviewsUpToDate: "The customer reviews already match your answers.",
  photosTitle: "Update the photos",
  photosHint:
    "Puts the photos from your answers in the photo gallery on the home page: added, re-ordered or taken out. No AI is used. Stored photo files are never removed. A gallery your team changed, or a gallery section your team deleted, is kept.",
  photosButton: "Update Photos",
  photosUpToDate: "The photos already match your answers.",
  noSections: "There is nothing the AI can write again on this site.",
  rewrite: UI_REWRITE,
  // Starts with the visible words ("Write Again"): the name must contain them.
  rewriteLabel: (section: string, page: string) =>
    `${UI_REWRITE}: ${section} section on the ${page} page`,
  rewriteAll: "Write the Whole Site Again",
  confirmAllTitle: "Write the whole site again?",
  confirmAllBody:
    "The text the AI wrote is replaced with new text. Your team's own work is kept where the new site has a place for it: pictures, hidden sections and sections added by hand. The current version stays in the history and can be restored.",
  replacedTitle: "Will be replaced",
  keptTitle: "Will be kept",
  notKeptTitle: "Cannot be kept",
  confirmAll: "Yes, Write It Again",
  cancel: "Cancel",
} as const;

export const SECTION_LABEL: Partial<Record<SectionType, string>> = {
  hero: "top banner",
  about: "about",
  services: "services",
  features: "features",
  team: "team",
  testimonials: "testimonials",
  pricing: "prices",
  custom: "other text",
  gallery: "gallery",
  faq: "questions",
  cta: "call to action",
  contact: "contact",
};

export const sectionLabel = (type: SectionType): string =>
  SECTION_LABEL[type] ?? type;

/** What went wrong and what to do, for each reason a request can fail. */
export const FAILURE: Record<FailureCode, { title: string; body: string }> = {
  not_signed_in: {
    title: "You are not signed in",
    body: "Writing a site needs a signed-in member of an organisation. Sign in (in another tab, so your answers stay here) and try again. Your answers are still on this page: nothing was sent and nothing was saved.",
  },
  no_company: {
    title: "Create a company first",
    body: "A site belongs to a company, and you have none yet. Create one under Your companies (in another tab, so your answers stay here), then try again. Nothing was sent and nothing was saved.",
  },
  no_company_client: {
    title: "There is no company yet",
    body: "A site belongs to a company, and none has been set up for you. Ask an administrator. Nothing was sent and nothing was saved.",
  },
  not_allowed: {
    title: "You may not write this site",
    body: "Writing a site with the AI is for the team and administrators on this company. Nothing was sent and nothing was saved. Ask an administrator.",
  },
  ai_not_set_up: {
    title: "The AI is not set up yet",
    body: "The AI service has no key yet, so no text was written. Your answers are not lost. Ask the owner to set up the AI, or open the editor and write the site by hand.",
  },
  invalid_request: {
    title: "Something is missing from the request",
    body: "The answers could not be checked. Go back, look at each step, and try again.",
  },
  not_found: {
    title: "The site was not found",
    body: "It may have been removed, or it belongs to someone else. Nothing was changed.",
  },
  section_not_found: {
    title: "That section is not there any more",
    body: "It was removed or changed since this page was loaded. Show the latest version and choose again.",
  },
  no_answers: {
    title: "This site has no saved answers",
    body: "It was imported from an existing site, not made from the questionnaire, so there are no answers to write it from. Nothing was changed. To write it again from the old site, use Import Again on the company page.",
  },
  conflict: {
    title: "Someone saved a newer version",
    body: "Nothing was written, so their work is safe. Show the latest version first, then write again if you still want to.",
  },
  limit_month: {
    title: "This month's AI allowance is used up",
    body: "To keep the cost under control, the team can use the AI a limited amount each month. Nothing was written and nothing was changed. The allowance starts again on the first of next month (UTC), or the owner can raise it. Your answers are still on this page.",
  },
  limit_day: {
    title: "Today's AI limit is reached",
    body: "To keep the cost under control, the team can ask the AI only so many times a day. Nothing was written and nothing was changed. The count starts again at midnight UTC, or the owner can raise the limit. Your answers are still on this page.",
  },
  limit_site: {
    title: "This site was written again too often",
    body: "It has been written again several times in the last hour, so the AI is resting for this site. Nothing was written and nothing was changed. Try again in about an hour. Your answers are still on this page.",
  },
  busy: {
    title: "This site is already being written",
    body: "Another request for this site is still running, perhaps in another tab. Nothing was written here. Wait for it to finish, then try again.",
  },
  api_error: {
    title: "The AI service did not answer",
    body: "It may be busy. Nothing was changed. Try again in a moment.",
  },
  timeout: {
    title: "The AI took too long",
    body: "It did not finish writing in time. Nothing was changed. Try again, or use a faster model.",
  },
  no_output: {
    title: "The AI did not return usable content",
    body: "The service declined or did not return the requested content. Nothing was changed. Try again, or check the model and service settings if this continues.",
  },
  truncated: {
    title: "The AI's answer was cut short",
    body: "The text it wrote was too long to finish. Nothing was changed. Try again; shorter descriptions help.",
  },
  invalid_output: {
    title: "The AI's text could not be used",
    body: "It was checked and corrected more than once and still did not fit the site. Nothing was changed. Try again.",
  },
  unreadable: {
    title: "This version cannot be opened",
    body: "It was saved by a newer version of the app. Nothing was changed.",
  },
  save_failed: {
    title: "The text could not be saved",
    body: "It was written but not stored, so nothing was changed. Try again.",
  },
  no_response: {
    title: "No answer came back",
    body: "The connection may have dropped, or it took too long, so we cannot tell whether the site was saved. Try again. If the site shows up twice in your list afterwards, the older one can be ignored.",
  },
  unexpected: {
    title: "Something went wrong",
    body: "Nothing was changed. Try again; if it keeps happening, tell the team.",
  },
};

/** Version history entries (what the history panel shows next to a version). */
export const SUMMARY = {
  all: "Wrote the whole site again with AI",
  created: "Wrote the site with AI",
  section: (type: SectionType) =>
    `Wrote the ${sectionLabel(type)} section again with AI`,
  footer: "Updated the footer links",
  reviews: "Updated the customer reviews",
  photos: "Updated the photos",
} as const;

/** A contact detail or a main button the team had changed, so the answers did not replace it. */
export const keptDetailWarning = (
  detail: "email" | "phone" | "address" | "hours" | "button" | "reviews",
  section: SectionType,
): string =>
  detail === "button"
    ? `The button in the ${sectionLabel(section)} section leads where your team set it, so your answers did not change it.`
    : detail === "reviews"
      ? `The reviews in the ${sectionLabel(section)} section were changed by your team, so your answers did not replace them.`
      : `The ${detail} in the ${sectionLabel(section)} section was changed by your team, so your answers did not replace it.`;

/** What an update of the reviews left as it was, in words. */
export const keptReviewsWarning = (
  kept: "changed" | "removed" | "own",
): string =>
  kept === "changed"
    ? "The reviews were changed by your team, so your answers did not replace them."
    : kept === "removed"
      ? "Your team removed the reviews section, so it was not put back."
      : "Your team made its own reviews section, so none was added.";

/** What an update of the photos left as it was, in words. */
export const keptPhotosWarning = (kept: "changed" | "removed"): string =>
  kept === "changed"
    ? "The photo gallery was changed by your team, so your answers did not replace it."
    : "Your team removed the photo gallery section, so it was not put back.";

/** A footer link the team had changed, so the answers did not replace it. */
export const keptLinkWarning = (label: string): string =>
  `The ${label} link in the footer was changed by your team, so your answers did not replace it.`;

/** Said after a rewrite, for each section that was meant to be kept and could not be. */
export const notKeptWarning = (type: SectionType, page: string): string =>
  `The ${sectionLabel(type)} section on the ${page} page could not be kept, so it is not in the new site. It is still in the version before.`;

const list = (items: readonly string[]): string => {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
};
const pictures = (count: number) =>
  count === 1 ? "1 picture" : `${count} pictures`;

/**
 * The lists the confirmation shows, in words, from what the server worked out
 * from the stored site (`SiteView.rewrite`). Every line names a page and a
 * section; nothing is generic. The three lines that are always true come last.
 */
export function describeRewrite(summary: RewriteSummary): {
  replaced: string[];
  kept: string[];
  notKept: string[];
} {
  const replaced = [
    ...summary.textReplaced.map(
      ({ page, sections }) =>
        `The text of the ${list(sections.map(sectionLabel))} on the ${page} page`,
    ),
    ...summary.pagesRemoved.map(
      (page) => `The ${page} page, which the answers no longer ask for`,
    ),
    ...summary.pagesAdded.map((page) => `A new ${page} page is added`),
    "Page names, the menu links and the search description of the site",
  ];
  const kept = [
    ...summary.pictures.map(
      ({ page, section, count }) =>
        `The ${pictures(count)} in the ${sectionLabel(section)} section on the ${page} page`,
    ),
    ...summary.hidden.map(
      ({ page, section }) =>
        `The ${sectionLabel(section)} section on the ${page} page stays hidden`,
    ),
    ...summary.addedByHand.map(({ page, section, movedTo }) =>
      movedTo
        ? `The ${sectionLabel(section)} section your team added on the ${page} page, moved to the ${movedTo} page`
        : `The ${sectionLabel(section)} section your team added on the ${page} page`,
    ),
    ...summary.pageSeo.map((page) => `The search settings of the ${page} page`),
    "The layout of each kept section, the design settings, the media library, forms, redirects and the blog",
  ];
  const notKept = summary.notKept.map(({ page, section, why }) =>
    why === "link"
      ? `The ${sectionLabel(section)} section your team added on the ${page} page links to a page the new site does not have`
      : `The ${sectionLabel(section)} section on the ${page} page: the new site has no place for it`,
  );
  return { replaced, kept, notKept };
}

/** Shown in place of the questionnaire and the import form (X.7). */
export const NO_COMPANY = {
  create: "Create a Company",
  body: {
    no_company:
      "A site belongs to a company, and you have none yet. Create one, then come back here.",
    no_company_client:
      "A site belongs to a company, and none has been set up for you. Ask an administrator.",
  },
} as const;
