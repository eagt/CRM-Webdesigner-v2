import type { ZodIssue } from "zod";
import {
  DEFAULT_TEMPLATE,
  QUESTIONNAIRE_ANSWERS_VERSION,
  QUESTIONNAIRE_STEPS,
  questionnaireAnswersSchema,
  questionnaireStepSchemas,
  type AudienceGoal,
  type FontMood,
  type PageOption,
  type QuestionnaireAnswers,
  type QuestionnaireStep,
  type QuestionnaireStepValues,
  type Theme,
  type ToneVoice,
  type UploadedLogo,
} from "@/spec";
import { hasContactMethod } from "./contact";
import { CHARACTERS, errorMessage, type ErrorKind } from "./strings";

/**
 * What the form holds while a person types: plain strings (an empty field is
 * `""`), turned into answers only when a step is checked. The answers schema
 * in `@/spec` judges what is valid, plus one rule for answers being sent
 * (`contact.ts`, P3.23); this file converts and maps the issues to fields.
 */
export interface ServiceDraft {
  /** A stable key for React and focus; not part of the answers. */
  key: number;
  name: string;
  description: string;
}

/** An uploaded photo with the description the person typed (P3.25b). */
export interface PhotoDraft {
  /** A stable key for React and focus; not part of the answers. */
  key: number;
  url: string;
  width: number;
  height: number;
  alt: string;
}

export interface ReviewDraft {
  /** A stable key for React and focus; not part of the answers. */
  key: number;
  quote: string;
  name: string;
  role: string;
}

export interface QuestionnaireDraft {
  business: {
    name: string;
    description: string;
    tagline: string;
    location: string;
    address: string;
    hours: string;
    facebook: string;
    instagram: string;
    currentWebsite: string;
    otherSocialLabel: string;
    otherSocialLink: string;
    language: string;
    email: string;
    phone: string;
  };
  services: ServiceDraft[];
  audience: {
    description: string;
    goals: AudienceGoal[];
    /** Kept in the draft while its goal is unticked, so ticking it again brings it back (P3.24). */
    bookingLink: string;
    shopLink: string;
  };
  tone: { voices: ToneVoice[]; notes: string };
  pages: PageOption[];
  /** "Proof and Photos" (P3.25a). Everything in it is optional. */
  proof: {
    difference: string;
    qualifications: string;
    /** Typed as text; a whole number of years when it is checked. */
    yearsTrading: string;
    reviews: ReviewDraft[];
    /** The person's word that each customer agreed to be quoted. */
    reviewsAgreed: boolean;
    /** Photos already stored (P3.25b); each needs a description. */
    photos: PhotoDraft[];
  };
  brand: {
    /** A logo uploaded in the form (P3.14). */
    logo: UploadedLogo | null;
    brandColor: string;
    secondaryColor: string;
    backgroundColor: string;
    textColor: string;
    /** Which theme the site has. `light` is the default and is left out of the answers. */
    theme: Theme;
    /** The template id (P10.2). The default template is left out of the answers. */
    template: string;
    fontMood: FontMood | "";
    fontName: string;
  };
}

/** A new, empty draft. Home is ticked (it is always part of a site) and the language starts at English. */
export function emptyDraft(): QuestionnaireDraft {
  return {
    business: {
      name: "",
      description: "",
      tagline: "",
      location: "",
      address: "",
      hours: "",
      facebook: "",
      instagram: "",
      currentWebsite: "",
      otherSocialLabel: "",
      otherSocialLink: "",
      language: "en",
      email: "",
      phone: "",
    },
    services: [{ key: 1, name: "", description: "" }],
    audience: { description: "", goals: [], bookingLink: "", shopLink: "" },
    tone: { voices: [], notes: "" },
    pages: ["home"],
    proof: {
      difference: "",
      qualifications: "",
      yearsTrading: "",
      reviews: [],
      reviewsAgreed: false,
      photos: [],
    },
    brand: {
      logo: null,
      brandColor: "",
      secondaryColor: "",
      backgroundColor: "",
      textColor: "",
      theme: "light",
      template: DEFAULT_TEMPLATE.id,
      fontMood: "",
      fontName: "",
    },
  };
}

/** `""` and whitespace become `undefined`, anything else is trimmed. */
function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/** Drop the keys that are `undefined`, so an absent optional is absent in the JSON. */
function compact<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T;
}

/**
 * The draft of one step as input for that step's schema. Not typed as the
 * answers: it may be invalid (that is what validation is for). An unchosen
 * radio is `undefined`, so the schema reports it as missing.
 */
export function stepInput(
  step: QuestionnaireStep,
  draft: QuestionnaireDraft,
): unknown {
  switch (step) {
    case "business": {
      const b = draft.business;
      return compact({
        name: b.name,
        description: b.description,
        tagline: optional(b.tagline),
        location: optional(b.location),
        address: optional(b.address),
        hours: optional(b.hours),
        facebook: optional(b.facebook),
        instagram: optional(b.instagram),
        currentWebsite: optional(b.currentWebsite),
        otherSocialLabel: optional(b.otherSocialLabel),
        otherSocialLink: optional(b.otherSocialLink),
        language: b.language,
        email: optional(b.email),
        phone: optional(b.phone),
      });
    }
    case "services":
      return {
        items: draft.services.map((service) =>
          compact({
            name: service.name,
            description: optional(service.description),
          }),
        ),
      };
    case "audience":
      return compact({
        description: draft.audience.description,
        goals: draft.audience.goals,
        // A link counts only while its goal is ticked (P3.24).
        bookingLink: draft.audience.goals.includes("book")
          ? optional(draft.audience.bookingLink)
          : undefined,
        shopLink: draft.audience.goals.includes("buy")
          ? optional(draft.audience.shopLink)
          : undefined,
      });
    case "tone":
      return compact({
        voices: draft.tone.voices,
        notes: optional(draft.tone.notes),
      });
    case "pages":
      return { wanted: draft.pages };
    case "proof": {
      const p = draft.proof;
      // A row left completely blank is not a review.
      const reviews = p.reviews
        .filter((r) => [r.quote, r.name, r.role].some((v) => v.trim() !== ""))
        .map((r) =>
          compact({
            quote: r.quote.trim(),
            name: r.name.trim(),
            role: optional(r.role),
          }),
        );
      const years = optional(p.yearsTrading);
      return compact({
        difference: optional(p.difference),
        qualifications: optional(p.qualifications),
        // Text that is not a number goes on as it is, so the schema refuses it.
        yearsTrading:
          years === undefined
            ? undefined
            : /^\d+$/.test(years)
              ? Number(years)
              : years,
        reviews: reviews.length > 0 ? reviews : undefined,
        // Only with reviews; unticked is left out, so the schema asks for it.
        reviewsAgreed: reviews.length > 0 && p.reviewsAgreed ? true : undefined,
        // The description is kept as typed (trimmed), empty included, so the
        // schema asks for it.
        photos:
          p.photos.length > 0
            ? p.photos.map(({ url, width, height, alt }) => ({
                url,
                width,
                height,
                alt: alt.trim(),
              }))
            : undefined,
      });
    }
    case "brand": {
      const b = draft.brand;
      return compact({
        logo: b.logo ?? undefined,
        brandColor: optional(b.brandColor)?.toLowerCase(),
        secondaryColor: optional(b.secondaryColor)?.toLowerCase(),
        backgroundColor: optional(b.backgroundColor)?.toLowerCase(),
        textColor: optional(b.textColor)?.toLowerCase(),
        theme: b.theme === "light" ? undefined : b.theme,
        template: b.template === DEFAULT_TEMPLATE.id ? undefined : b.template,
        fontMood: b.fontMood || undefined,
        fontName: optional(b.fontName),
      });
    }
  }
}

/** Field errors by field id (see `fieldId`). */
export type FieldErrors = Record<string, string>;

type PathKey = string | number | symbol;

/** The value at an issue's path in the input, or `undefined`. */
function valueAt(input: unknown, path: readonly PathKey[]): unknown {
  let current = input;
  for (const key of path) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<PathKey, unknown>)[key];
  }
  return current;
}

function kindOf(issue: ZodIssue, input: unknown): ErrorKind {
  // Nothing there (an empty required field, an unchosen radio): whatever the
  // schema called it, to a person it is "required".
  if (valueAt(input, issue.path) === undefined) return "required";
  if (issue.code === "too_small") {
    const { origin, minimum } = issue as { origin: string; minimum: unknown };
    if ((origin === "string" || origin === "array") && Number(minimum) === 1) {
      return "required";
    }
    return "invalid";
  }
  if (issue.code === "too_big") return "tooLong";
  return "invalid";
}

/** The key of the message table: the issue path without the step's list positions. */
function messageKey(step: QuestionnaireStep, path: readonly PathKey[]): string {
  const keys = path.filter((key) => typeof key !== "number").map(String);
  return [step, ...keys].join(".");
}

/** Where a field is shown: the `services` list uses its position (`services.0.name`). */
function fieldPath(step: QuestionnaireStep, path: readonly PathKey[]): string {
  const keys = path.map(String);
  if (step === "services" && keys[0] === "items") keys.shift();
  return [step, ...keys].join(".");
}

export type StepResult<S extends QuestionnaireStep> =
  | { ok: true; value: QuestionnaireStepValues[S] }
  | { ok: false; errors: FieldErrors };

/** Check one step. On failure, one message per field (the first issue wins). */
export function validateStep<S extends QuestionnaireStep>(
  step: S,
  draft: QuestionnaireDraft,
): StepResult<S> {
  const input = stepInput(step, draft);
  const result = questionnaireStepSchemas[step].safeParse(input);
  const errors: FieldErrors = {};
  for (const issue of result.error?.issues ?? []) {
    const id = fieldPath(step, issue.path);
    if (id in errors) continue;
    const kind = kindOf(issue, input);
    const text = valueAt(input, issue.path);
    // Services say exactly how far over the limit the text is.
    errors[id] =
      step === "services" &&
      issue.code === "too_big" &&
      typeof text === "string"
        ? CHARACTERS.over(text.trim().length, Number(issue.maximum))
        : errorMessage(messageKey(step, issue.path), kind);
  }
  // Checked beside the schema, not after it, so a person sees it together with
  // the step's other problems. A mistyped email or phone number counts as
  // given: its own message says what is wrong.
  if (
    step === "business" &&
    !hasContactMethod({
      email: optional(draft.business.email),
      phone: optional(draft.business.phone),
    })
  ) {
    errors["business.email"] = errorMessage("business.email", "required");
  }
  if (result.success && Object.keys(errors).length === 0) {
    return { ok: true, value: result.data as QuestionnaireStepValues[S] };
  }
  return { ok: false, errors };
}

/** Every step, as answers. `ok: false` lists the steps that fail, in order. */
export function draftToAnswers(
  draft: QuestionnaireDraft,
):
  | { ok: true; answers: QuestionnaireAnswers }
  | { ok: false; failing: QuestionnaireStep[] } {
  const failing = QUESTIONNAIRE_STEPS.filter(
    (step) => !validateStep(step, draft).ok,
  );
  if (failing.length > 0) return { ok: false, failing };
  const proof = stepInput("proof", draft) as Record<string, unknown>;
  const answers = questionnaireAnswersSchema.parse({
    answersVersion: QUESTIONNAIRE_ANSWERS_VERSION,
    business: stepInput("business", draft),
    services: stepInput("services", draft),
    audience: stepInput("audience", draft),
    tone: stepInput("tone", draft),
    pages: stepInput("pages", draft),
    // Nothing given: no key, so the answers read as they did before the step.
    ...(Object.keys(proof).length > 0 ? { proof } : {}),
    brand: stepInput("brand", draft),
  });
  return { ok: true, answers };
}

/**
 * The draft that would produce `answers` (to edit answers that were saved).
 * One answer has no place in the draft: `brand.logoUrl`, an old link that no
 * site ever used (P3.22). Saving the form drops it; the versions saved before
 * keep it.
 */
export function answersToDraft(
  answers: QuestionnaireAnswers,
): QuestionnaireDraft {
  const { business, services, audience, tone, pages, brand, proof } = answers;
  return {
    business: {
      name: business.name,
      description: business.description,
      tagline: business.tagline ?? "",
      location: business.location ?? "",
      address: business.address ?? "",
      hours: business.hours ?? "",
      facebook: business.facebook ?? "",
      instagram: business.instagram ?? "",
      currentWebsite: business.currentWebsite ?? "",
      otherSocialLabel: business.otherSocialLabel ?? "",
      otherSocialLink: business.otherSocialLink ?? "",
      language: business.language,
      email: business.email ?? "",
      phone: business.phone ?? "",
    },
    services: services.items.map((item, index) => ({
      key: index + 1,
      name: item.name,
      description: item.description ?? "",
    })),
    audience: {
      description: audience.description,
      goals: [...audience.goals],
      bookingLink: audience.bookingLink ?? "",
      shopLink: audience.shopLink ?? "",
    },
    tone: { voices: [...tone.voices], notes: tone.notes ?? "" },
    pages: [...pages.wanted],
    proof: {
      difference: proof?.difference ?? "",
      qualifications: proof?.qualifications ?? "",
      yearsTrading:
        proof?.yearsTrading === undefined ? "" : String(proof.yearsTrading),
      reviews: (proof?.reviews ?? []).map((review, index) => ({
        key: index + 1,
        quote: review.quote,
        name: review.name,
        role: review.role ?? "",
      })),
      reviewsAgreed: proof?.reviewsAgreed === true,
      photos: (proof?.photos ?? []).map((photo, index) => ({
        key: index + 1,
        ...photo,
      })),
    },
    brand: {
      logo: brand.logo ?? null,
      brandColor: brand.brandColor ?? "",
      secondaryColor: brand.secondaryColor ?? "",
      backgroundColor: brand.backgroundColor ?? "",
      textColor: brand.textColor ?? "",
      theme: brand.theme ?? "light",
      template: brand.template ?? DEFAULT_TEMPLATE.id,
      fontMood: brand.fontMood,
      fontName: brand.fontName ?? "",
    },
  };
}
