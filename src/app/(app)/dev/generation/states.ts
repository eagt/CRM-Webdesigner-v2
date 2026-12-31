import type { FlowState } from "@/crm/generation/state";
import type { SiteView } from "@/crm/generation/types";
import { questionnaireAnswersSchema, type QuestionnaireAnswers } from "@/spec";

/**
 * The states of the generation screen (P3.6) as fixed data, for the preview
 * page the screenshot tests open. Nothing here is real: no site, no server, no
 * AI. The ready state is the questionnaire's own completion page, so it is not
 * listed.
 */

const SITE: SiteView = {
  siteId: "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f",
  version: 2,
  pages: [
    {
      id: "page_home",
      title: "Home",
      sections: [
        { id: "sec_home_hero", type: "hero" },
        { id: "sec_home_services", type: "services" },
      ],
    },
    {
      id: "page_about",
      title: "About",
      sections: [{ id: "sec_about_about", type: "about" }],
    },
    {
      id: "page_contact",
      title: "Contact",
      sections: [{ id: "sec_contact_contact", type: "contact" }],
    },
  ],
};

/** The same site after the team worked on it: what a rewrite would replace and keep (P4.12). */
const TEAM_SITE: SiteView = {
  ...SITE,
  version: 4,
  rewrite: {
    textReplaced: [
      { page: "Home", sections: ["hero", "services", "footer"] },
      { page: "About", sections: ["about", "footer"] },
      { page: "Contact", sections: ["contact", "footer"] },
    ],
    pagesRemoved: ["About"],
    pagesAdded: [],
    pictures: [{ page: "Home", section: "hero", count: 2 }],
    hidden: [{ page: "About", section: "about" }],
    addedByHand: [
      { page: "Home", section: "services" },
      { page: "About", section: "services", movedTo: "Home" },
    ],
    pageSeo: ["Contact"],
    notKept: [
      { page: "Contact", section: "contact", why: "no-place" },
      { page: "Home", section: "hero", why: "link" },
    ],
  },
};

const CREATE_REQUEST = (answers: QuestionnaireAnswers) =>
  ({ kind: "create", answers }) as const;

export const PREVIEW_ANSWERS: QuestionnaireAnswers =
  questionnaireAnswersSchema.parse({
    answersVersion: 1,
    business: {
      name: "Ash Plumbing",
      description: "Emergency and planned plumbing for homes.",
      language: "en",
      email: "hello@ashplumbing.example",
    },
    services: { items: [{ name: "Boiler repair" }] },
    audience: {
      description: "Homeowners with a leak or a broken boiler.",
      goals: ["enquire"],
    },
    tone: { voices: ["professional"] },
    pages: { wanted: ["home"] },
    brand: { fontMood: "modern" },
  });

export const PREVIEW_STATES = {
  working: {
    phase: "working",
    request: CREATE_REQUEST(PREVIEW_ANSWERS),
  },
  "working-section": {
    phase: "working",
    request: {
      kind: "section",
      siteId: SITE.siteId,
      baseVersion: 2,
      sectionId: "sec_home_hero",
    },
    site: SITE,
  },
  "error-ai-not-set-up": {
    phase: "error",
    request: CREATE_REQUEST(PREVIEW_ANSWERS),
    code: "ai_not_set_up",
  },
  "error-saved-answers": {
    phase: "error",
    request: CREATE_REQUEST(PREVIEW_ANSWERS),
    code: "invalid_output",
    site: { ...SITE, version: 1, pages: [] },
  },
  "error-conflict": {
    phase: "error",
    request: { kind: "all", siteId: SITE.siteId, baseVersion: 2 },
    code: "conflict",
    site: { ...SITE, version: 5 },
  },
  done: { phase: "done", did: "create", site: SITE, warnings: [] },
  "done-team-work": {
    phase: "done",
    did: "all",
    site: TEAM_SITE,
    warnings: [],
  },
  "done-warnings": {
    phase: "done",
    did: "all",
    site: { ...SITE, version: 3 },
    warnings: [
      "The contact page has no section: no email, phone or location was given.",
    ],
  },
} satisfies Record<string, FlowState>;

export type PreviewState = keyof typeof PREVIEW_STATES;

/**
 * Whether `name` is one of the states above. `Object.hasOwn`, not `in`: names
 * such as `constructor` and `toString` are on every object's prototype, so `in`
 * called them states and the page rendered one that does not exist.
 */
export function isPreviewState(name: string): name is PreviewState {
  return Object.hasOwn(PREVIEW_STATES, name);
}
