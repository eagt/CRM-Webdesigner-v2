import {
  QUESTIONNAIRE_LIMITS,
  type AudienceGoal,
  type FontMood,
  type PageOption,
  type QuestionnaireStep,
  type ToneVoice,
} from "@/spec";

/**
 * Every word the questionnaire shows, in one place (English). Labels, hints,
 * error messages and the messages about the colour and the font. Nothing else
 * in `src/crm/questionnaire` writes a sentence, so a translation or an edit is
 * one file. Functions take plain values and return a string.
 */

export const STEP_LABELS: Record<QuestionnaireStep | "review", string> = {
  business: "Your Business",
  services: "Services",
  audience: "Audience",
  tone: "Tone of Voice",
  pages: "Pages",
  proof: "Proof and Photos",
  brand: "Brand Style",
  review: "Review",
};

export const STEP_INTRO: Record<QuestionnaireStep | "review", string> = {
  business: "Tell us the basics. We use these words as the starting point.",
  services: `What do you offer? Add the main things, one per box. Each name can be up to ${QUESTIONNAIRE_LIMITS.serviceName} characters and each description up to ${QUESTIONNAIRE_LIMITS.serviceDescription}.`,
  audience: "Who is the site for, and what should a visitor do first?",
  tone: "How should the site sound?",
  pages: "Which pages do you want?",
  proof:
    "Show visitors why they can trust you. Everything on this step is optional: leave out what you do not have.",
  brand: "Choose how the site should look. You can change all of this later.",
  review: "Check your answers. Choose Edit to change one.",
};

export const UI = {
  title: "Create a site from a questionnaire",
  progressLabel: "Questionnaire progress",
  stepOf: (current: number, total: number) => `Step ${current} of ${total}`,
  stepDone: "done",
  stepCurrent: "current step",
  back: "Back",
  next: "Next",
  review: "Review Answers",
  finish: "Finish Questionnaire",
  edit: "Edit",
  required: "required",
  optional: "optional",
  errorSummaryTitle: (count: number) =>
    count === 1
      ? "There is 1 thing to fix before you continue"
      : `There are ${count} things to fix before you continue`,
  notProvided: "Not provided",
} as const;

export const FIELDS = {
  business: {
    name: {
      label: "Business name",
      hint: "As customers know it.",
    },
    description: {
      label: "What does the business do?",
      hint: "A few sentences. Say what you offer and what makes you different.",
    },
    tagline: {
      label: "Tagline",
      hint: "A short line, if you have one.",
    },
    location: {
      label: "Where are you based?",
      hint: "A town or region, if customers visit or you serve one area.",
    },
    address: { label: "Full address", hint: "Shown on the contact section." },
    hours: {
      label: "Opening hours",
      hint: "One line per entry, for example Mon–Fri: 9–5.",
    },
    facebook: { label: "Facebook", hint: "Your https:// profile link." },
    instagram: { label: "Instagram", hint: "Your https:// profile link." },
    otherSocialLabel: {
      label: "Other social media name",
      hint: "For example, LinkedIn or Mastodon.",
    },
    otherSocialLink: {
      label: "Other social media link",
      hint: "Your https:// profile link.",
    },
    currentWebsite: {
      label: "Current website",
      hint: "For the team only; we will not fetch it here.",
    },
    language: {
      label: "Site language",
      hint: "The language the text of the site is written in.",
    },
    contact: {
      legend: "How can customers contact you?",
      hint: "Give an email address or a phone number. One is enough, or give both. Your location alone is not enough.",
    },
    email: {
      label: "Contact email",
      hint: "Shown on the contact page.",
    },
    phone: {
      label: "Contact phone",
      hint: "Shown on the contact page.",
    },
  },
  services: {
    legend: "Services",
    name: (n: number) => `Service ${n} name`,
    description: (n: number) => `Service ${n} description`,
    descriptionHint: "One or two sentences, if you like.",
    add: "Add a Service",
    remove: (n: number) => `Remove Service ${n}`,
    limit: (max: number) => `You can list up to ${max} services.`,
    removed: (n: number) => `Service ${n} removed.`,
  },
  audience: {
    description: {
      label: "Who are your customers?",
      hint: "Who they are, what they need, and what worries them.",
    },
    goals: {
      legend: "What should a visitor do first?",
      hint: "Choose one or more. The first one you tick sets the main button on the site.",
    },
    bookingLink: {
      label: "Booking link",
      hint: "Where visitors book. It must start with https://. The main button opens it when this is the first thing you ticked. Leave it empty and the button goes to your contact details.",
    },
    shopLink: {
      label: "Shop link",
      hint: "Where visitors buy. It must start with https://. The main button opens it when this is the first thing you ticked. Leave it empty and the button goes to your contact details.",
    },
  },
  proof: {
    difference: {
      label: "What makes you different?",
      hint: "One or two facts a visitor should know. We may use them in the text of the site.",
    },
    qualifications: {
      label: "Qualifications or accreditations",
      hint: "Only what you really hold. We will not add any.",
    },
    yearsTrading: {
      label: "Years trading",
      hint: "A whole number, such as 12.",
    },
    reviews: {
      legend: "Customer reviews",
      hint: `Up to ${QUESTIONNAIRE_LIMITS.reviews}. We show each one exactly as you type it here. We never rewrite a review. With no reviews, the site has no reviews section.`,
      quote: (n: number) => `Review ${n} quote`,
      name: (n: number) => `Review ${n} name`,
      role: (n: number) => `Review ${n} role`,
      roleHint: "For example, Regular customer.",
      add: "Add a Review",
      remove: (n: number) => `Remove Review ${n}`,
      limit: (max: number) => `You can add up to ${max} reviews.`,
      removed: (n: number) => `Review ${n} removed.`,
    },
    agreed: {
      label: "Each of these customers agreed to be quoted on my website.",
      hint: "Only quote people who said yes.",
    },
    photos: {
      legend: "Photos",
      hint: `A PNG, JPEG or WebP picture, up to 5 MB each. Up to ${QUESTIONNAIRE_LIMITS.photos} photos, shown together in a gallery on the home page. Each photo needs a short description for people who cannot see it. With no photos, the site has no gallery.`,
      button: "Add Photo",
      fileLabel: "Photo file",
      alt: (n: number) => `Photo ${n} description`,
      altHint: "What the photo shows, in a few words.",
      previewAlt: "",
      remove: (n: number) => `Remove Photo ${n}`,
      removed: (n: number) => `Photo ${n} removed.`,
      uploading: "Uploading…",
      done: (n: number) => `Photo ${n} uploaded. Describe it below.`,
      limit: (max: number) => `You can add up to ${max} photos.`,
      unavailable:
        "Uploading is not available here. Ask the team to add your photos.",
    },
  },
  tone: {
    voices: {
      legend: "How should the site sound?",
      hint: "Choose one or more. The first one you tick matters most.",
    },
    notes: {
      label: "Anything else about the voice?",
      hint: "Words to use or avoid, for example.",
    },
  },
  pages: {
    legend: "Pages",
    hint: "More page types arrive with new sections.",
    homeNote: "Always included",
  },
  brand: {
    logoUpload: {
      legend: "Logo",
      hint: "A PNG, JPEG or WebP picture, up to 2 MB. We also make a small icon for the browser tab from it.",
      button: "Upload Logo",
      fileLabel: "Logo file",
      remove: "Remove Logo",
      previewAlt: "Your uploaded logo",
      unavailable:
        "Uploading is not available here. Ask the team to add your logo.",
      uploading: "Uploading…",
      done: "Logo uploaded.",
    },
    brandColor: {
      label: "Brand colour",
      hint: "Your main colour, as a hex code such as #1a73e8. Leave empty to let us choose.",
      pick: "Pick a colour",
      clear: "Clear Colour",
    },
    secondaryColor: {
      label: "Secondary colour",
      hint: "Used for quieter text. Leave empty to let us choose.",
      pick: "Pick a secondary colour",
      clear: "Clear Colour",
    },
    backgroundColor: {
      label: "Background colour",
      hint: "The colour behind the pages. Leave empty to let us choose.",
      pick: "Pick a background colour",
      clear: "Clear Colour",
    },
    textColor: {
      label: "Text colour",
      hint: "The colour of the main text. Leave empty to let us choose.",
      pick: "Pick a text colour",
      clear: "Clear Colour",
    },
    theme: {
      legend: "Which theme should the site have?",
      hint: "Your colours apply to the main theme: the light one, or the dark one if you choose Dark.",
      light: { label: "Light", hint: "A light page, as most sites have." },
      dark: { label: "Dark", hint: "The whole site is dark." },
      both: {
        label: "Light and Dark",
        hint: "A Dark Theme button in the top bar lets visitors switch. It starts with their device setting.",
      },
    },
    template: {
      legend: "Which look should the site start from?",
      hint: "The layout, shapes and type of the site. Your colours and fonts, if you give them, are laid over it, and you can change the look later in the editor.",
    },
    fontMood: {
      legend: "Font mood",
      hint: "The feel of the lettering.",
    },
    fontName: {
      label: "A font you would like",
      hint: "Optional. We use fonts from our own list.",
    },
  },
} as const;

export const TONE_LABELS: Record<ToneVoice, { label: string; hint: string }> = {
  friendly: { label: "Friendly", hint: "Relaxed and approachable." },
  professional: { label: "Professional", hint: "Clear and businesslike." },
  confident: { label: "Confident", hint: "Direct and sure of itself." },
  warm: { label: "Warm", hint: "Personal and caring." },
  playful: { label: "Playful", hint: "Light, with some humour." },
};

export const GOAL_LABELS: Record<AudienceGoal, string> = {
  enquire: "Get in touch",
  book: "Book a visit or appointment",
  buy: "Buy something",
  visit: "Come to the premises",
  learn: "Learn about us",
};

export const PAGE_LABELS: Record<PageOption, string> = {
  home: "Home",
  about: "About",
  services: "Services",
  contact: "Contact",
};

export const MOOD_LABELS: Record<FontMood, { label: string; hint: string }> = {
  modern: { label: "Modern", hint: "Clean and simple lettering." },
  classic: { label: "Classic", hint: "Traditional, with a touch of elegance." },
  playful: { label: "Playful", hint: "Rounded and friendly lettering." },
};

export const LANGUAGE_LABELS: Record<string, string> = {
  en: "English",
  "en-GB": "English (UK)",
  es: "Spanish",
  fr: "French",
  de: "German",
  it: "Italian",
  nl: "Dutch",
  pt: "Portuguese",
};

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Character limits, for the fields that count them. */
export const CHARACTERS = {
  count: (length: number, max: number) => `${length} of ${max} characters`,
  reached: (max: number) =>
    `You have reached the maximum of ${max} characters for this field.`,
  over: (length: number, max: number) =>
    `${length} of ${max} characters. Remove ${length - max}.`,
};

export type ErrorKind = "required" | "tooLong" | "invalid";

/**
 * Messages by field. The key is the path of the field in the answers without
 * the step and without list positions (`items.name` for every service name).
 * A field with no entry uses `DEFAULT_ERRORS`.
 */
export const DEFAULT_ERRORS: Record<ErrorKind, string> = {
  required: "Fill in this field.",
  tooLong: "This is too long. Shorten it.",
  invalid: "This is not valid. Check it and try again.",
};

export const FIELD_ERRORS: Record<
  string,
  Partial<Record<ErrorKind, string>>
> = {
  "business.name": { required: "Enter the business name." },
  "business.description": {
    required: "Say what the business does.",
  },
  "business.language": {
    required: "Choose the site language.",
    invalid: "Choose one of the languages in the list.",
  },
  "business.email": {
    required: "Enter an email address or a phone number. One is enough.",
    invalid: "Enter an email address such as hello@example.com.",
  },
  "business.facebook": {
    invalid: "Enter a valid https:// link without a username or password.",
    tooLong: "Use a shorter web address.",
  },
  "business.instagram": {
    invalid: "Enter a valid https:// link without a username or password.",
    tooLong: "Use a shorter web address.",
  },
  "business.otherSocialLink": {
    invalid: "Enter a valid https:// link without a username or password.",
    tooLong: "Use a shorter web address.",
  },
  "business.currentWebsite": {
    invalid: "Enter a valid https:// link without a username or password.",
    tooLong: "Use a shorter web address.",
  },
  "business.phone": {
    invalid: "Enter a phone number using digits, spaces and + ( ) . -",
  },
  "services.items": {
    required: "Add at least one service.",
    tooLong: "Remove a service: the limit is reached.",
  },
  "services.items.name": { required: "Enter the name of the service." },
  "audience.description": { required: "Describe your customers." },
  "audience.goals": {
    required: "Choose at least one thing a visitor should do first.",
    invalid: "List each goal once.",
  },
  "audience.bookingLink": {
    invalid:
      "Enter a web address that starts with https://, such as https://example.com/book.",
    tooLong: "Use a shorter web address.",
  },
  "audience.shopLink": {
    invalid:
      "Enter a web address that starts with https://, such as https://example.com/shop.",
    tooLong: "Use a shorter web address.",
  },
  "proof.difference": { tooLong: "Use a shorter text." },
  "proof.qualifications": { tooLong: "Use a shorter text." },
  "proof.yearsTrading": {
    invalid: "Enter a whole number of years, from 1 to 200.",
    tooLong: "Enter a whole number of years, from 1 to 200.",
  },
  "proof.reviews": { tooLong: "Remove a review: the limit is reached." },
  "proof.reviews.quote": { required: "Enter what the customer said." },
  "proof.reviews.name": {
    required: "Enter the customer's name, or remove this review.",
  },
  "proof.reviews.role": { tooLong: "Use a shorter role." },
  "proof.photos": { tooLong: "Remove a photo: the limit is reached." },
  "proof.photos.alt": {
    required: "Describe this photo in a few words.",
    tooLong: "Use a shorter description.",
  },
  "proof.reviewsAgreed": {
    required:
      "Tick the box to confirm that your customers agreed to be quoted.",
    invalid: "Tick the box to confirm that your customers agreed to be quoted.",
  },
  "tone.voices": {
    required: "Choose at least one way the site should sound.",
    invalid: "List each voice once.",
  },
  "pages.wanted": {
    required: "Choose at least one page.",
    invalid: "Keep the home page and list each page once.",
  },
  "brand.brandColor": {
    invalid: "Enter a colour as # and six hex digits, such as #1a73e8.",
  },
  "brand.secondaryColor": {
    invalid: "Enter a colour as # and six hex digits, such as #1a73e8.",
  },
  "brand.backgroundColor": {
    invalid: "Enter a colour as # and six hex digits, such as #1a73e8.",
  },
  "brand.textColor": {
    invalid: "Enter a colour as # and six hex digits, such as #1a73e8.",
  },
  "brand.theme": { invalid: "Choose Light, Dark, or Light and Dark." },
  "brand.template": { invalid: "Choose one of the looks." },
  "brand.fontMood": { required: "Choose a font mood." },
  "brand.fontName": {
    invalid: "Use letters, numbers, spaces and hyphens only.",
  },
};

export function errorMessage(path: string, kind: ErrorKind): string {
  return FIELD_ERRORS[path]?.[kind] ?? DEFAULT_ERRORS[kind];
}

// ---------------------------------------------------------------------------
// Colour and font feedback
// ---------------------------------------------------------------------------

/** Why a logo was not uploaded, in words. */
export const LOGO_FAILURES = {
  type: "Use a PNG, JPEG or WebP picture.",
  empty: "That file is empty.",
  "too-large": (limitBytes: number) =>
    `That file is too large. The most is ${Math.floor(limitBytes / (1024 * 1024))} MB.`,
  unreadable: "We could not read that picture. Try another file.",
  "storage-full": "There is no room left to store files.",
  "signed-out": "Sign in again to upload a logo.",
  invalid: "The logo could not be uploaded. Try again.",
  content:
    "That file is not a PNG, JPEG or WebP picture, so we did not keep it. Try another file.",
  limit: "You have tried several times. Ask the team to add your logo.",
  failed: "The logo could not be uploaded. Try again.",
} as const;

/** Why a photo was not uploaded, in words. */
export const PHOTO_FAILURES = {
  type: "Use a PNG, JPEG or WebP picture.",
  empty: "That file is empty.",
  "too-large": (limitBytes: number) =>
    `That file is too large. The most is ${Math.floor(limitBytes / (1024 * 1024))} MB.`,
  unreadable: "We could not read that picture. Try another file.",
  "storage-full": "There is no room left to store files.",
  "signed-out": "Sign in again to upload a photo.",
  invalid: "The photo could not be uploaded. Try again.",
  content:
    "That file is not a PNG, JPEG or WebP picture, so we did not keep it. Try another file.",
  limit: "You have tried several times. Ask the team to add your photos.",
  failed: "The photo could not be uploaded. Try again.",
} as const;

export const COLOR_FEEDBACK = {
  /** A colour other than the primary that is hard to read where it is used. */
  adjustedHere: (hex: string, ratio: string, suggestion: string) =>
    `${hex} is hard to read here (contrast ${ratio}:1, at least 4.5:1 is needed). We will use ${suggestion} instead.`,
  okSecondary: (hex: string) => `${hex} is easy to read as quieter text.`,
  okText: (hex: string) => `${hex} is easy to read as the main text.`,
  okBackground: (hex: string) =>
    `${hex} will be the background. Text and buttons are checked against it.`,
  ok: (hex: string) =>
    `${hex} works well on the page: text and buttons made from it are easy to read.`,
  adjusted: (hex: string, ratio: string, suggestion: string) =>
    `${hex} is too light to read as text or on buttons (contrast ${ratio}:1, at least 4.5:1 is needed). We will use ${suggestion} instead.`,
} as const;

export const FONT_FEEDBACK = {
  none: (heading: string, body: string) =>
    heading === body
      ? `We will use ${heading} for headings and text.`
      : `We will use ${heading} for headings and ${body} for text.`,
  curated: (family: string, usedFor: string) =>
    `${family} is on our font list. We will use it for ${usedFor}.`,
  curatedOffMood: (family: string, mood: string, usedFor: string) =>
    `${family} is on our font list, but it is not usually chosen for a ${mood} look. We will still use it for ${usedFor}.`,
  curatedOther: (other: string) =>
    ` ${other} will be used for the rest, as it suits the mood you chose.`,
  unlisted: (name: string, heading: string, body: string) =>
    `We do not have "${name}" on our font list. We will use ${
      heading === body ? heading : `${heading} and ${body}`
    } instead, which suits the mood you chose. You can ask the team about a custom font later.`,
} as const;

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

export const REVIEW_LABELS = {
  name: "Business name",
  description: "What it does",
  tagline: "Tagline",
  location: "Location",
  address: "Full address",
  hours: "Opening hours",
  facebook: "Facebook",
  instagram: "Instagram",
  currentWebsite: "Current website",
  otherSocialLabel: "Other social media name",
  otherSocialLink: "Other social media link",
  language: "Language",
  email: "Email",
  phone: "Phone",
  services: "Services",
  audience: "Customers",
  goals: "First actions",
  bookingLink: "Booking link",
  shopLink: "Shop link",
  voices: "Voice",
  notes: "Voice notes",
  pages: "Pages",
  difference: "What makes you different",
  qualifications: "Qualifications",
  yearsTrading: "Years trading",
  reviews: "Customer reviews",
  review: "Review",
  photo: "Photo",
  logo: "Logo",
  brandColor: "Brand colour",
  secondaryColor: "Secondary colour",
  backgroundColor: "Background colour",
  textColor: "Text colour",
  theme: "Theme",
  template: "Look",
  fontMood: "Font mood",
  fontName: "Font",
} as const;

/** The label of a field by its key, for the error summary (`services.0.name`). */
export function fieldLabel(key: string): string {
  const parts = key.split(".");
  const [step, second, third] = parts;
  if (step === "services") {
    if (second === undefined) return FIELDS.services.legend;
    const n = Number(second) + 1;
    return third === "description"
      ? FIELDS.services.description(n)
      : FIELDS.services.name(n);
  }
  if (step === "proof" && second === "reviews" && /^\d+$/.test(third ?? "")) {
    const n = Number(third) + 1;
    const r = FIELDS.proof.reviews;
    return parts[3] === "role"
      ? r.role(n)
      : parts[3] === "name"
        ? r.name(n)
        : r.quote(n);
  }
  if (step === "proof" && second === "photos") {
    return /^\d+$/.test(third ?? "")
      ? FIELDS.proof.photos.alt(Number(third) + 1)
      : FIELDS.proof.photos.legend;
  }
  switch (key) {
    case "business.name":
    case "business.description":
    case "business.tagline":
    case "business.location":
    case "business.address":
    case "business.hours":
    case "business.facebook":
    case "business.instagram":
    case "business.currentWebsite":
    case "business.otherSocialLabel":
    case "business.otherSocialLink":
    case "business.language":
    case "business.email":
    case "business.phone":
      return FIELDS.business[
        second as Exclude<keyof typeof FIELDS.business, "contact">
      ].label;
    case "audience.description":
      return FIELDS.audience.description.label;
    case "audience.goals":
      return FIELDS.audience.goals.legend;
    case "audience.bookingLink":
      return FIELDS.audience.bookingLink.label;
    case "audience.shopLink":
      return FIELDS.audience.shopLink.label;
    case "tone.voices":
      return FIELDS.tone.voices.legend;
    case "tone.notes":
      return FIELDS.tone.notes.label;
    case "pages.wanted":
      return FIELDS.pages.legend;
    case "proof.difference":
      return FIELDS.proof.difference.label;
    case "proof.qualifications":
      return FIELDS.proof.qualifications.label;
    case "proof.yearsTrading":
      return FIELDS.proof.yearsTrading.label;
    case "proof.reviews":
      return FIELDS.proof.reviews.legend;
    case "proof.reviewsAgreed":
      return FIELDS.proof.agreed.label;
    case "brand.brandColor":
      return FIELDS.brand.brandColor.label;
    case "brand.secondaryColor":
      return FIELDS.brand.secondaryColor.label;
    case "brand.backgroundColor":
      return FIELDS.brand.backgroundColor.label;
    case "brand.textColor":
      return FIELDS.brand.textColor.label;
    case "brand.theme":
      return REVIEW_LABELS.theme;
    case "brand.template":
      return FIELDS.brand.template.legend;
    case "brand.fontMood":
      return FIELDS.brand.fontMood.legend;
    case "brand.fontName":
      return FIELDS.brand.fontName.label;
    default:
      return key;
  }
}

// ---------------------------------------------------------------------------
// The client's screens (P5.9)
// ---------------------------------------------------------------------------

/** What a client is told when sending did not work, in plain words. */
export const CLIENT_PROBLEM = {
  invalid: "Some answers are not valid. Go back and check them.",
  not_allowed:
    "You are not allowed to send answers for this company. Ask the person who invited you.",
  not_found: "This company could not be found. Ask the person who invited you.",
  already_done: "Your answers for this company were already sent. Thank you.",
  logo_rejected:
    "We could not accept your logo, so nothing was sent. Go back and remove the logo. Then upload it again, or send your answers without it and ask the team to add it.",
  photos_rejected:
    "We could not accept your photos, so nothing was sent. Go back and remove the photo that failed. Then upload it again, or send your answers without it and ask the team to add it.",
  failed: "Your answers could not be sent. Nothing was lost: try again.",
} as const;

/**
 * Every word of the client's send and thank-you screens. They live here, not
 * in `ClientQuestionnaire`, so a server page can read them too (a server
 * component cannot read a value exported from a "use client" module).
 */
export const clientStrings = {
  title: "Tell us about your business",
  problem: CLIENT_PROBLEM,
  thanks: {
    title: "Thank you",
    body: "Your answers were sent to the team. They will take it from here, and you do not need to do anything else. You can close this page.",
  },
  send: {
    title: "Send your answers",
    sending: "Sending your answers…",
    body: "That was the last question. Sending gives your answers to the team.",
    submit: "Send My Answers",
    again: "Send Again",
    back: "Go Back and Change an Answer",
  },
} as const;
