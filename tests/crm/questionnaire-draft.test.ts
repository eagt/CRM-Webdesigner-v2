import { describe, expect, it } from "vitest";
import {
  answersToDraft,
  draftToAnswers,
  emptyDraft,
  stepInput,
  validateStep,
  type QuestionnaireDraft,
} from "@/crm/questionnaire/draft";
import { colorFeedback, fontFeedback } from "@/crm/questionnaire/feedback";
import {
  DEFAULT_ERRORS,
  fieldLabel,
  FIELD_ERRORS,
} from "@/crm/questionnaire/strings";
import {
  QUESTIONNAIRE_LIMITS,
  QUESTIONNAIRE_STEPS,
  questionnaireAnswersSchema,
  questionnaireStepSchemas,
  type QuestionnaireAnswers,
} from "@/spec";
import bakery from "../fixtures/questionnaire/bakery.json";
import minimal from "../fixtures/questionnaire/minimal.json";

const answers = (value: unknown) => questionnaireAnswersSchema.parse(value);

function draftOf(value: unknown): QuestionnaireDraft {
  return answersToDraft(answers(value));
}

describe("the draft and the answers", () => {
  it("round-trips: answers to a draft and back give the same answers", () => {
    for (const fixture of [bakery, minimal]) {
      const result = draftToAnswers(draftOf(fixture));
      expect(result).toEqual({ ok: true, answers: answers(fixture) });
    }
  });

  it("leaves an empty optional field out of the answers (absent, never an empty string)", () => {
    const draft = draftOf(minimal);
    const result = draftToAnswers(draft);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const json = JSON.stringify(result.answers);
      expect(json).not.toContain('""');
      expect(result.answers.business).not.toHaveProperty("tagline");
      expect(result.answers.brand).not.toHaveProperty("brandColor");
    }
  });

  it("trims what was typed and lower-cases the colour", () => {
    const draft = draftOf(minimal);
    draft.business.name = "  Ash Plumbing \n";
    draft.brand.brandColor = " #1A73E8 ";
    draft.brand.fontName = "  Inter ";
    const result = draftToAnswers(draft);
    expect(result.ok && result.answers.business.name).toBe("Ash Plumbing");
    expect(result.ok && result.answers.brand.brandColor).toBe("#1a73e8");
    expect(result.ok && result.answers.brand.fontName).toBe("Inter");
  });

  it("does not change the draft it reads", () => {
    const draft = draftOf(bakery);
    const before = structuredClone(draft);
    draftToAnswers(draft);
    for (const step of QUESTIONNAIRE_STEPS) validateStep(step, draft);
    expect(draft).toEqual(before);
  });

  it("starts empty with the home page ticked, English, and one blank service", () => {
    const draft = emptyDraft();
    expect(draft.pages).toEqual(["home"]);
    expect(draft.business.language).toBe("en");
    expect(draft.services).toHaveLength(1);
    const result = draftToAnswers(draft);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.failing).toEqual([
      "business",
      "services",
      "audience",
      "tone",
      "brand",
    ]);
  });

  it("gives a fresh object each time", () => {
    expect(emptyDraft()).not.toBe(emptyDraft());
    expect(emptyDraft().services).not.toBe(emptyDraft().services);
  });

  it("builds the step input an unchosen radio as missing, not as an empty string", () => {
    const input = stepInput("audience", emptyDraft()) as Record<
      string,
      unknown
    >;
    expect("goal" in input).toBe(false);
  });
});

describe("validating one step", () => {
  it("passes a valid step and returns its value", () => {
    for (const step of QUESTIONNAIRE_STEPS) {
      const result = validateStep(step, draftOf(bakery));
      expect(result.ok, step).toBe(true);
    }
  });

  it("reports an empty required field as required, with the field's own words", () => {
    const result = validateStep("business", emptyDraft());
    expect(result).toEqual({
      ok: false,
      errors: {
        "business.name": FIELD_ERRORS["business.name"]?.required,
        "business.description": FIELD_ERRORS["business.description"]?.required,
      },
    });
  });

  it("reports an unchosen radio as required", () => {
    expect(validateStep("tone", emptyDraft())).toEqual({
      ok: false,
      errors: { "tone.voice": FIELD_ERRORS["tone.voice"]?.required },
    });
    const audience = validateStep("audience", emptyDraft());
    expect(!audience.ok && audience.errors["audience.goal"]).toBe(
      FIELD_ERRORS["audience.goal"]?.required,
    );
    expect(validateStep("brand", emptyDraft())).toEqual({
      ok: false,
      errors: { "brand.fontMood": FIELD_ERRORS["brand.fontMood"]?.required },
    });
  });

  it("reports too-long text as too long", () => {
    const draft = draftOf(bakery);
    draft.business.name = "a".repeat(QUESTIONNAIRE_LIMITS.name + 1);
    expect(validateStep("business", draft)).toEqual({
      ok: false,
      errors: { "business.name": DEFAULT_ERRORS.tooLong },
    });
  });

  it("reports a malformed value as invalid, per field", () => {
    const draft = draftOf(bakery);
    draft.business.email = "not an email";
    draft.business.phone = "call me";
    expect(validateStep("business", draft)).toEqual({
      ok: false,
      errors: {
        "business.email": FIELD_ERRORS["business.email"]?.invalid,
        "business.phone": FIELD_ERRORS["business.phone"]?.invalid,
      },
    });
    draft.brand.brandColor = "red";
    draft.brand.logoUrl = "logo.png";
    draft.brand.fontName = "Inter; evil";
    expect(validateStep("brand", draft)).toEqual({
      ok: false,
      errors: {
        "brand.brandColor": FIELD_ERRORS["brand.brandColor"]?.invalid,
        "brand.logoUrl": FIELD_ERRORS["brand.logoUrl"]?.invalid,
        "brand.fontName": FIELD_ERRORS["brand.fontName"]?.invalid,
      },
    });
  });

  it("puts a service error at the service's position", () => {
    const draft = draftOf(bakery);
    draft.services[1] = { key: 2, name: "  ", description: "" };
    expect(validateStep("services", draft)).toEqual({
      ok: false,
      errors: {
        "services.1.name": FIELD_ERRORS["services.items.name"]?.required,
      },
    });
  });

  it("refuses an empty list of services and one that is too long", () => {
    const draft = draftOf(bakery);
    draft.services = [];
    expect(validateStep("services", draft)).toEqual({
      ok: false,
      errors: { services: FIELD_ERRORS["services.items"]?.required },
    });
    draft.services = Array.from(
      { length: QUESTIONNAIRE_LIMITS.services + 1 },
      (_, i) => ({ key: i, name: `S${i}`, description: "" }),
    );
    expect(validateStep("services", draft)).toEqual({
      ok: false,
      errors: { services: FIELD_ERRORS["services.items"]?.tooLong },
    });
  });

  it("refuses a pages list without home", () => {
    const draft = draftOf(bakery);
    draft.pages = ["about"];
    const result = validateStep("pages", draft);
    expect(result.ok).toBe(false);
    expect(!result.ok && Object.keys(result.errors)).toEqual(["pages.wanted"]);
  });

  it("every key of the message table is a field the answers have", () => {
    const known = new Set<string>([
      "services.items",
      "services.items.name",
      "services.items.description",
    ]);
    for (const step of QUESTIONNAIRE_STEPS) {
      for (const key of Object.keys(questionnaireStepSchemas[step].shape)) {
        known.add(`${step}.${key}`);
      }
    }
    for (const key of Object.keys(FIELD_ERRORS)) {
      expect(known, key).toContain(key);
    }
  });
});

describe("field labels (for the error summary)", () => {
  it("names every field the validation can report", () => {
    const draft = emptyDraft();
    for (const step of QUESTIONNAIRE_STEPS) {
      const result = validateStep(step, draft);
      if (!result.ok) {
        for (const key of Object.keys(result.errors)) {
          expect(fieldLabel(key), key).not.toBe(key);
        }
      }
    }
    expect(fieldLabel("services.2.name")).toBe("Service 3 name");
    expect(fieldLabel("services.0.description")).toBe("Service 1 description");
  });
});

describe("colour feedback", () => {
  it("says nothing for an empty field and flags a malformed one", () => {
    expect(colorFeedback("")).toEqual({ kind: "empty" });
    expect(colorFeedback("  ")).toEqual({ kind: "empty" });
    for (const bad of ["red", "#fff", "#12345", "1a73e8"]) {
      expect(colorFeedback(bad), bad).toEqual({ kind: "invalid" });
    }
  });

  it("accepts a colour that reads well as it is", () => {
    const feedback = colorFeedback("#1D4ED8");
    expect(feedback.kind).toBe("ok");
    expect(feedback.kind === "ok" && feedback.message).toContain("#1d4ed8");
  });

  it("warns about a pale colour and says which shade will be used", () => {
    const feedback = colorFeedback("#ffeb3b");
    expect(feedback.kind).toBe("adjusted");
    if (feedback.kind === "adjusted") {
      expect(feedback.suggestion).toMatch(/^#[0-9a-f]{6}$/);
      expect(feedback.message).toContain("#ffeb3b");
      expect(feedback.message).toContain(feedback.suggestion);
      expect(feedback.message).toContain("4.5:1");
    }
  });

  it("never shows a failing ratio as the ratio it needs", () => {
    // A colour just under 4.5:1 must not read "4.50:1".
    for (const hex of ["#777777", "#787878", "#7a7a7a"]) {
      const feedback = colorFeedback(hex);
      if (feedback.kind === "adjusted") {
        expect(feedback.message).not.toContain("(contrast 4.50:1");
      }
    }
  });

  it("is deterministic and case-insensitive", () => {
    expect(colorFeedback("#B45309")).toEqual(colorFeedback("#b45309"));
  });
});

describe("font feedback", () => {
  it("names the pairing when no font is typed", () => {
    const feedback = fontFeedback({ fontMood: "modern" });
    expect(feedback.kind).toBe("none");
    expect(feedback.message).toContain("Inter");
  });

  it("confirms a listed font and tells when its mood differs", () => {
    expect(
      fontFeedback({ fontMood: "classic", fontName: "lora" }).message,
    ).toContain("Lora is on our font list");
    const off = fontFeedback({ fontMood: "playful", fontName: "Lora" });
    expect(off.kind).toBe("curated");
    expect(off.message).toContain("not usually chosen for a playful look");
  });

  it("tells the person when the name is not on the list, and what is used instead", () => {
    const feedback = fontFeedback({
      fontMood: "classic",
      fontName: "Papyrus",
    });
    expect(feedback.kind).toBe("unlisted");
    expect(feedback.message).toContain('"Papyrus"');
    expect(feedback.message).toContain("Playfair Display");
    expect(feedback.message).toContain("Source Sans 3");
  });
});

describe("types", () => {
  it("the answers type is what the schema infers", () => {
    const value: QuestionnaireAnswers = answers(minimal);
    expect(value.business.name).toBe("Ash Plumbing");
  });
});
