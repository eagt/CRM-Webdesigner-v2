import { z } from "zod";
import {
  findCuratedFont,
  FONT_MOODS,
  fontPairingsByMood,
  type CuratedFont,
  type FontMood,
  type FontPairing,
} from "./fonts";
import { FONT_FAMILY_MAX_LENGTH } from "./tokens";
import type { SiteSource } from "./schema";
import { hexColorSchema, httpUrlSchema, languageTagSchema } from "./primitives";

/**
 * The questionnaire's answers (P3.1): what a person tells us about a business
 * so that a site can be drawn up from it (P3.3) and re-drawn later (P3.2 keeps
 * the answers in `source.questionnaireAnswers`).
 *
 * This file defines the steps, the shape of the answers and the rules for each
 * step. It holds no words for people (labels, hints and error messages live in
 * `src/crm/questionnaire/strings.ts`) and no UI. It sits in `src/spec` so that
 * `src/ai` (which may import only `src/spec`) can read the same schema.
 *
 * Same rules as the spec: every object is STRICT, there are no defaults (input
 * equals output), an optional text is absent or non-empty, never `""`. The
 * answers are plain JSON, so they fit `source.questionnaireAnswers`
 * (`jsonObjectSchema`) without a change to the spec.
 *
 * `answersVersion` is the version of THIS shape, kept inside the answers so the
 * shape can change without a `schemaVersion` bump while the stored field is
 * still an open JSON object. P3.2 decides how the stored field is typed.
 */

export const QUESTIONNAIRE_ANSWERS_VERSION = 1;

/** The steps, in the order a person sees them. A review screen follows the last one (UI only). */
/** The themes a site can have: light, dark, or both with a switch (P3.13). */
export const THEMES = ["light", "dark", "both"] as const;
export type Theme = (typeof THEMES)[number];

export const QUESTIONNAIRE_STEPS = [
  "business",
  "services",
  "audience",
  "tone",
  "pages",
  "proof",
  "brand",
] as const;
export type QuestionnaireStep = (typeof QUESTIONNAIRE_STEPS)[number];

/** Limits shared by the schema and the UI (the UI shows them in hints). */
export const QUESTIONNAIRE_LIMITS = {
  name: 80,
  tagline: 120,
  description: 600,
  location: 120,
  address: 500,
  hours: 500,
  email: 254,
  phone: 30,
  serviceName: 80,
  serviceDescription: 600,
  services: 8,
  audience: 400,
  toneNotes: 300,
  logoUrl: 2048,
  /** The booking and shop links (P3.24). */
  link: 2048,
  /** "Proof and Photos" (P3.25a). */
  difference: 500,
  qualifications: 500,
  /** The most reviews a site shows. */
  reviews: 6,
  reviewQuote: 500,
  reviewName: 80,
  reviewRole: 80,
  yearsTrading: 200,
  /** Photos (P3.25b): at most six, each with a short description (alt text). */
  photos: 6,
  photoAlt: 150,
} as const;

/** What a visitor should do first. Drives the main button of the site. */
export const AUDIENCE_GOALS = [
  "enquire",
  "book",
  "buy",
  "visit",
  "learn",
] as const;
export type AudienceGoal = (typeof AUDIENCE_GOALS)[number];

export const TONE_VOICES = [
  "friendly",
  "professional",
  "confident",
  "warm",
  "playful",
] as const;
export type ToneVoice = (typeof TONE_VOICES)[number];

/**
 * Pages a person can ask for. Only types the renderer can draw today are
 * offered; a new page type is an additive change here (and in the strings).
 * `home` is always part of the answer.
 */
export const PAGE_OPTIONS = ["home", "about", "services", "contact"] as const;
export type PageOption = (typeof PAGE_OPTIONS)[number];

/** Languages offered in the UI. The schema accepts any BCP 47 tag. */
export const LANGUAGE_OPTIONS = [
  "en",
  "en-GB",
  "es",
  "fr",
  "de",
  "it",
  "nl",
  "pt",
] as const;

// ---------------------------------------------------------------------------
// Text rules
// ---------------------------------------------------------------------------

/** A required text: trimmed, non-empty, at most `max` characters. */
const text = (max: number) => z.string().trim().min(1).max(max);

const PHONE = /^\+?[\d\s().-]{5,}$/;

// ---------------------------------------------------------------------------
// One schema per step
// ---------------------------------------------------------------------------

/**
 * A link for the main button (P3.24): `https` only, no name or password in it,
 * no longer than `QUESTIONNAIRE_LIMITS.link`. Stricter than `httpUrlSchema`,
 * which a site's own links use.
 */
export const buttonLinkSchema = z
  .string()
  .max(QUESTIONNAIRE_LIMITS.link)
  .pipe(
    z.url({ protocol: /^https$/ }).refine(
      (value) => {
        // Runs even when the address is invalid: say yes then, the check above refuses it.
        const url = URL.parse(value);
        return url === null || (url.username === "" && url.password === "");
      },
      { message: "Leave out a name and password" },
    ),
  );

export const businessStepSchema = z.strictObject({
  name: text(QUESTIONNAIRE_LIMITS.name),
  /** What the business does, in a few sentences. */
  description: text(QUESTIONNAIRE_LIMITS.description),
  tagline: text(QUESTIONNAIRE_LIMITS.tagline).optional(),
  location: text(QUESTIONNAIRE_LIMITS.location).optional(),
  address: text(QUESTIONNAIRE_LIMITS.address).optional(),
  hours: text(QUESTIONNAIRE_LIMITS.hours).optional(),
  facebook: buttonLinkSchema.optional(),
  instagram: buttonLinkSchema.optional(),
  currentWebsite: buttonLinkSchema.optional(),
  otherSocialLabel: text(80).optional(),
  otherSocialLink: buttonLinkSchema.optional(),
  /** The language the site is written in. */
  language: languageTagSchema,
  email: z.email().max(QUESTIONNAIRE_LIMITS.email).optional(),
  phone: z
    .string()
    .trim()
    .max(QUESTIONNAIRE_LIMITS.phone)
    .regex(PHONE, "Use digits, spaces and + ( ) . - only")
    .optional(),
});

export const serviceSchema = z.strictObject({
  name: text(QUESTIONNAIRE_LIMITS.serviceName),
  description: text(QUESTIONNAIRE_LIMITS.serviceDescription).optional(),
});

export const servicesStepSchema = z.strictObject({
  items: z.array(serviceSchema).min(1).max(QUESTIONNAIRE_LIMITS.services),
});

export const audienceStepSchema = z.strictObject({
  /** Who the customers are. */
  description: text(QUESTIONNAIRE_LIMITS.audience),
  /** What a visitor should do first: one or more, each once, most important first. */
  goals: z
    .array(z.enum(AUDIENCE_GOALS))
    .min(1)
    .refine((goals) => new Set(goals).size === goals.length, {
      message: "List each goal once",
    }),
  /** Where "Book a visit or appointment" leads (P3.24). Optional, `https` only. */
  bookingLink: buttonLinkSchema.optional(),
  /** Where "Buy something" leads (P3.24). Optional, `https` only. */
  shopLink: buttonLinkSchema.optional(),
});

/**
 * The link the main button opens (P3.24): the link of the FIRST goal, when that
 * goal is "book" or "buy" and has one; otherwise `null` and the button leads to
 * the contact section. A link of any other goal is not used.
 */
export function mainButtonLink(answers: {
  audience: {
    goals: readonly AudienceGoal[];
    bookingLink?: string;
    shopLink?: string;
  };
}): string | null {
  const { goals, bookingLink, shopLink } = answers.audience;
  if (goals[0] === "book") return bookingLink ?? null;
  if (goals[0] === "buy") return shopLink ?? null;
  return null;
}

/**
 * Answers saved before several choices were allowed hold one string (`goal`,
 * `voice`). They read as a list of one (`goals`, `voices`), so no stored site
 * needs a migration.
 */
function oneToMany(one: string, many: string) {
  return (value: unknown): unknown => {
    if (
      typeof value === "object" &&
      value !== null &&
      one in value &&
      !(many in value)
    ) {
      const { [one]: single, ...rest } = value as Record<string, unknown>;
      return { ...rest, [many]: [single] };
    }
    return value;
  };
}

/** The audience as stored: also accepts answers saved with one `goal`. */
const storedAudienceSchema = z.preprocess(
  oneToMany("goal", "goals"),
  audienceStepSchema,
);

export const toneStepSchema = z.strictObject({
  /** How the site should sound: one or more, each once, most important first. */
  voices: z
    .array(z.enum(TONE_VOICES))
    .min(1)
    .refine((voices) => new Set(voices).size === voices.length, {
      message: "List each voice once",
    }),
  notes: text(QUESTIONNAIRE_LIMITS.toneNotes).optional(),
});

/** The tone as stored: also accepts answers saved with one `voice`. */
const storedToneSchema = z.preprocess(
  oneToMany("voice", "voices"),
  toneStepSchema,
);

export const pagesStepSchema = z.strictObject({
  wanted: z
    .array(z.enum(PAGE_OPTIONS))
    .min(1)
    .refine((pages) => new Set(pages).size === pages.length, {
      message: "List each page once",
    })
    .refine((pages) => pages.includes("home"), {
      message: "The home page is always part of the site",
    }),
});

/**
 * A font family a person typed. Same rule as `design.tokens.fonts`, so a name
 * that passes here can be stored as a family later.
 */
const namedFontSchema = z
  .string()
  .trim()
  .max(FONT_FAMILY_MAX_LENGTH)
  .regex(
    /^[A-Za-z0-9](?:[A-Za-z0-9 -]*[A-Za-z0-9])?$/,
    "Use letters, numbers, spaces and hyphens only",
  );

/** A picture the person uploaded (P3.14): where it is stored and how big it is. */
const storedPictureSchema = z.strictObject({
  url: httpUrlSchema.max(QUESTIONNAIRE_LIMITS.logoUrl),
  width: z.number().int().min(1).max(10000),
  height: z.number().int().min(1).max(10000),
});

/** An uploaded logo, with the small square copy made for the browser tab. */
export const uploadedLogoSchema = storedPictureSchema.extend({
  icon: storedPictureSchema.optional(),
});

export type UploadedLogo = z.infer<typeof uploadedLogoSchema>;

export const brandStepSchema = z.strictObject({
  /**
   * Old answers only: a link to the logo. The form stopped asking for it in
   * P3.22, because no site ever used it (only `logo` reaches the site). The key
   * stays so that answers saved before are still valid.
   */
  logoUrl: httpUrlSchema.max(QUESTIONNAIRE_LIMITS.logoUrl).optional(),
  /**
   * A logo the person uploaded (P3.14). The site uses it in the header and,
   * as its small copy, as the browser-tab icon.
   */
  logo: uploadedLogoSchema.optional(),
  /**
   * The one brand colour. Absent means "choose for me": the template's colours
   * are used. Never adjusted here; P3.4 generates the palette and adjusts it.
   */
  brandColor: hexColorSchema.optional(),
  /**
   * Three more colours a person may already have in mind (P3.12). Each is
   * optional and, like the primary, never adjusted here: `brandPalette`
   * decides what a colour that cannot be read becomes.
   */
  secondaryColor: hexColorSchema.optional(),
  backgroundColor: hexColorSchema.optional(),
  textColor: hexColorSchema.optional(),
  /**
   * Which theme the site has (P3.13). Absent means `light`. `dark`: the whole
   * site is dark. `both`: light and dark, with a switch in the header.
   */
  theme: z.enum(THEMES).optional(),
  /**
   * The template the person picked (P10.2): the id of one of `TEMPLATES`. Absent
   * means the default template. The id is plain text, like `design.template`,
   * so a template this code does not know falls back to the default
   * (`templateForAnswers`). It is the choice made when the site was built; after
   * that, `design.template` is the truth (the editor can switch it).
   */
  template: z
    .string()
    .max(40)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "A template id")
    .optional(),
  fontMood: z.enum(FONT_MOODS),
  /** A font the person would like. Resolved by `resolveFontChoice`. */
  fontName: namedFontSchema.optional(),
});

/** One customer review, shown word for word (P3.25a). */
export const reviewSchema = z.strictObject({
  quote: text(QUESTIONNAIRE_LIMITS.reviewQuote),
  name: text(QUESTIONNAIRE_LIMITS.reviewName),
  /** For example "Regular customer". */
  role: text(QUESTIONNAIRE_LIMITS.reviewRole).optional(),
});
export type Review = z.infer<typeof reviewSchema>;

/** A photo the person uploaded (P3.25b): where it is stored, how big, and what it shows. */
export const proofPhotoSchema = storedPictureSchema.extend({
  /** Required: a short description for people who cannot see the photo. */
  alt: text(QUESTIONNAIRE_LIMITS.photoAlt),
});
export type ProofPhoto = z.infer<typeof proofPhotoSchema>;

/**
 * "Proof and Photos" (P3.25a), all optional. The difference, qualifications and
 * years are facts the AI may use. The reviews are never sent to the AI: code
 * puts them, unchanged, in a testimonials section. Reviews need the person's
 * word that each customer agreed to be quoted (`reviewsAgreed`).
 */
export const proofStepSchema = z
  .strictObject({
    /** What makes the business different. */
    difference: text(QUESTIONNAIRE_LIMITS.difference).optional(),
    qualifications: text(QUESTIONNAIRE_LIMITS.qualifications).optional(),
    yearsTrading: z
      .number()
      .int()
      .min(1)
      .max(QUESTIONNAIRE_LIMITS.yearsTrading)
      .optional(),
    reviews: z
      .array(reviewSchema)
      .min(1)
      .max(QUESTIONNAIRE_LIMITS.reviews)
      .optional(),
    /** The person confirms every customer agreed to be quoted. Only ever `true`. */
    reviewsAgreed: z.literal(true).optional(),
    /** Photos of the business (P3.25b), shown in a gallery on the home page. */
    photos: z
      .array(proofPhotoSchema)
      .min(1)
      .max(QUESTIONNAIRE_LIMITS.photos)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.reviews && value.reviewsAgreed !== true) {
      ctx.addIssue({
        code: "custom",
        path: ["reviewsAgreed"],
        message: "Confirm that each customer agreed to be quoted",
      });
    }
  });

export const questionnaireStepSchemas = {
  business: businessStepSchema,
  services: servicesStepSchema,
  audience: audienceStepSchema,
  tone: toneStepSchema,
  pages: pagesStepSchema,
  proof: proofStepSchema,
  brand: brandStepSchema,
} as const satisfies Record<QuestionnaireStep, z.ZodType>;

// ---------------------------------------------------------------------------
// The answers
// ---------------------------------------------------------------------------

export const questionnaireAnswersSchema = z.strictObject({
  answersVersion: z.literal(QUESTIONNAIRE_ANSWERS_VERSION),
  business: businessStepSchema,
  services: servicesStepSchema,
  audience: storedAudienceSchema,
  tone: storedToneSchema,
  pages: pagesStepSchema,
  /** Optional and additive (P3.25a): answers saved without it are still valid. */
  proof: proofStepSchema.optional(),
  brand: brandStepSchema,
});

export type QuestionnaireAnswers = z.infer<typeof questionnaireAnswersSchema>;
export type QuestionnaireStepValues = {
  [S in QuestionnaireStep]: z.infer<(typeof questionnaireStepSchemas)[S]>;
};
export type ProofAnswers = z.infer<typeof proofStepSchema>;

// ---------------------------------------------------------------------------
// The named font
// ---------------------------------------------------------------------------

/**
 * What becomes of the font a person typed, in data (the words are the UI's):
 *
 * - `none`: no name given; the mood's default pairing is used.
 * - `curated`: the name is on the curated list (spelled as stored in `font`).
 *   `suitsMood` says whether the family carries the chosen mood.
 * - `unlisted`: the name is not on the list, so the mood's default pairing is
 *   used and the person must be told (`fallback` is that pairing). Only listed
 *   families are loaded, so an unlisted name is never requested from Google.
 *
 * P3.4 turns this into tokens; P3.1 only decides and reports it.
 */
export type FontChoice =
  | { readonly kind: "none"; readonly fallback: FontPairing }
  | {
      readonly kind: "curated";
      readonly font: CuratedFont;
      readonly suitsMood: boolean;
      readonly fallback: FontPairing;
    }
  | {
      readonly kind: "unlisted";
      readonly name: string;
      readonly fallback: FontPairing;
    };

/** The default pairing of a mood (the first one listed). */
export function defaultPairing(mood: FontMood): FontPairing {
  const [first] = fontPairingsByMood(mood);
  if (!first) throw new RangeError(`No font pairing for mood "${mood}"`);
  return first;
}

export function resolveFontChoice(brand: {
  readonly fontMood: FontMood;
  readonly fontName?: string | undefined;
}): FontChoice {
  const fallback = defaultPairing(brand.fontMood);
  const name = brand.fontName?.trim();
  if (!name) return { kind: "none", fallback };
  const font = findCuratedFont(name);
  if (!font) return { kind: "unlisted", name, fallback };
  return {
    kind: "curated",
    font,
    suitsMood: font.moods.includes(brand.fontMood),
    fallback,
  };
}

// ---------------------------------------------------------------------------
// Stored in a spec (P3.2)
// ---------------------------------------------------------------------------

/**
 * What `source.questionnaireAnswers` accepts: a JSON object, and when it has an
 * `answersVersion` it must be valid questionnaire answers (issues keep their
 * path inside the answers). An object WITHOUT `answersVersion` is accepted as
 * it always was (an open JSON object), so specs saved before P3.2 stay valid
 * and no `schemaVersion` bump is needed: no spec could hold the new key before
 * the answers were stored (P3.1 wrote nothing). Such an object is "legacy":
 * `readQuestionnaireAnswers` returns `null` for it, and re-generation needs
 * new answers.
 *
 * The type stays a JSON object, so the spec's inferred type does not change;
 * read the answers typed with `readQuestionnaireAnswers`.
 */
export const storedQuestionnaireAnswersSchema = z
  .record(z.string(), z.json())
  .superRefine((value, ctx) => {
    if (!("answersVersion" in value)) return;
    const result = questionnaireAnswersSchema.safeParse(value);
    if (result.success) return;
    for (const issue of result.error.issues) {
      ctx.addIssue({
        code: "custom",
        path: issue.path,
        message: issue.message,
      });
    }
  });

/** The source of a questionnaire site: validated answers, ready to store. */
export function questionnaireSource(answers: QuestionnaireAnswers): {
  origin: "questionnaire";
  questionnaireAnswers: QuestionnaireAnswers;
} {
  return {
    origin: "questionnaire",
    questionnaireAnswers: questionnaireAnswersSchema.parse(answers),
  };
}

/**
 * The typed answers kept in a spec, for re-generation. `null` when the site
 * came from a URL, or the stored object is legacy (saved before the answers
 * had a shape): there is nothing to regenerate from.
 */
export function readQuestionnaireAnswers(
  source: SiteSource,
): QuestionnaireAnswers | null {
  if (source.origin !== "questionnaire") return null;
  const result = questionnaireAnswersSchema.safeParse(
    source.questionnaireAnswers,
  );
  return result.success ? result.data : null;
}
