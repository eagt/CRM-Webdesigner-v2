import { describe, expect, it } from "vitest";
import {
  answersToDraft,
  draftToAnswers,
  emptyDraft,
  stepInput,
  validateStep,
  type QuestionnaireDraft,
} from "@/crm/questionnaire/draft";
import {
  colorFeedback,
  colorsFeedback,
  fontFeedback,
} from "@/crm/questionnaire/feedback";
import {
  DEFAULT_ERRORS,
  errorMessage,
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
import minimalContact from "../fixtures/questionnaire/minimal-contact.json";
import proofFixture from "../fixtures/questionnaire/proof.json";

const answers = (value: unknown) => questionnaireAnswersSchema.parse(value);

function draftOf(value: unknown): QuestionnaireDraft {
  return answersToDraft(answers(value));
}

describe("the draft and the answers", () => {
  it("round-trips: answers to a draft and back give the same answers", () => {
    const brand = { ...bakery.brand, logoUrl: undefined };
    for (const fixture of [{ ...bakery, brand }, minimalContact]) {
      const result = draftToAnswers(draftOf(fixture));
      expect(result).toEqual({ ok: true, answers: answers(fixture) });
    }
  });

  it("drops the old logo link of saved answers, and nothing else (P3.22)", () => {
    expect(bakery.brand.logoUrl).toBeTruthy();
    const draft = draftOf(bakery);
    expect(draft.brand).not.toHaveProperty("logoUrl");
    const result = draftToAnswers(draft);
    const brand = { ...bakery.brand, logoUrl: undefined };
    expect(result).toEqual({
      ok: true,
      answers: answers({ ...bakery, brand }),
    });
    expect(result.ok && result.answers.brand).not.toHaveProperty("logoUrl");
  });

  it("leaves an empty optional field out of the answers (absent, never an empty string)", () => {
    const draft = draftOf(minimalContact);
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
    const draft = draftOf(minimalContact);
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
    // The proof step is optional: an empty one is valid.
    expect(validateStep("proof", draft).ok).toBe(true);
  });

  it("gives a fresh object each time", () => {
    expect(emptyDraft()).not.toBe(emptyDraft());
    expect(emptyDraft().services).not.toBe(emptyDraft().services);
  });

  it("builds the step input an unchosen goal list as empty", () => {
    const input = stepInput("audience", emptyDraft()) as Record<
      string,
      unknown
    >;
    expect(input.goals).toEqual([]);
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
        "business.email": FIELD_ERRORS["business.email"]?.required,
      },
    });
  });

  it("reports an unchosen radio as required", () => {
    expect(validateStep("tone", emptyDraft())).toEqual({
      ok: false,
      errors: { "tone.voices": FIELD_ERRORS["tone.voices"]?.required },
    });
    const audience = validateStep("audience", emptyDraft());
    expect(!audience.ok && audience.errors["audience.goals"]).toBe(
      FIELD_ERRORS["audience.goals"]?.required,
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
    draft.brand.fontName = "Inter; evil";
    expect(validateStep("brand", draft)).toEqual({
      ok: false,
      errors: {
        "brand.brandColor": FIELD_ERRORS["brand.brandColor"]?.invalid,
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
      // Reviews are a list, like the services (P3.25a).
      "proof.reviews.quote",
      "proof.reviews.name",
      "proof.reviews.role",
      // Photos are a list too (P3.25b).
      "proof.photos.alt",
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

describe("the four brand colours in the draft", () => {
  it("starts empty, and leaves an empty colour out of the answers", () => {
    const brand = emptyDraft().brand;
    expect([
      brand.secondaryColor,
      brand.backgroundColor,
      brand.textColor,
    ]).toEqual(["", "", ""]);
    const result = draftToAnswers(draftOf(minimalContact));
    expect(result.ok).toBe(true);
    if (result.ok) {
      for (const key of ["secondaryColor", "backgroundColor", "textColor"]) {
        expect(result.answers.brand).not.toHaveProperty(key);
      }
    }
  });

  it("trims and lower-cases each colour, and reads them back into the draft", () => {
    const draft = draftOf(minimalContact);
    draft.brand.secondaryColor = " #4B5563 ";
    draft.brand.backgroundColor = "#FFFBE6";
    draft.brand.textColor = "#1C1917 ";
    const result = draftToAnswers(draft);
    expect(result.ok && result.answers.brand).toMatchObject({
      secondaryColor: "#4b5563",
      backgroundColor: "#fffbe6",
      textColor: "#1c1917",
    });
    if (result.ok) {
      const back = answersToDraft(result.answers);
      expect(back.brand.secondaryColor).toBe("#4b5563");
      expect(back.brand.backgroundColor).toBe("#fffbe6");
      expect(back.brand.textColor).toBe("#1c1917");
    }
  });

  it("puts a malformed colour at its own field, in words", () => {
    const draft = draftOf(minimalContact);
    draft.brand.secondaryColor = "grey";
    draft.brand.backgroundColor = "#fff";
    draft.brand.textColor = "black";
    expect(validateStep("brand", draft)).toEqual({
      ok: false,
      errors: {
        "brand.secondaryColor": FIELD_ERRORS["brand.secondaryColor"]?.invalid,
        "brand.backgroundColor": FIELD_ERRORS["brand.backgroundColor"]?.invalid,
        "brand.textColor": FIELD_ERRORS["brand.textColor"]?.invalid,
      },
    });
    expect(fieldLabel("brand.secondaryColor")).toBe("Secondary colour");
    expect(fieldLabel("brand.backgroundColor")).toBe("Background colour");
    expect(fieldLabel("brand.textColor")).toBe("Text colour");
  });
});

describe("feedback on the four colours", () => {
  const none = {
    brandColor: "",
    secondaryColor: "",
    backgroundColor: "",
    textColor: "",
  };

  it("says nothing for an empty field and flags a malformed one, per colour", () => {
    const result = colorsFeedback({ ...none, secondaryColor: "grey" });
    expect(result.brandColor).toEqual({ kind: "empty" });
    expect(result.secondaryColor).toEqual({ kind: "invalid" });
  });

  it("accepts a secondary and a text colour that read well, and says so", () => {
    const result = colorsFeedback({
      ...none,
      secondaryColor: "#4b5563",
      textColor: "#1c1917",
    });
    expect(result.secondaryColor.kind).toBe("ok");
    expect(result.textColor.kind).toBe("ok");
  });

  it("warns about a secondary that is too faint and names the shade that will be used", () => {
    const result = colorsFeedback({ ...none, secondaryColor: "#cccccc" });
    const feedback = result.secondaryColor;
    expect(feedback.kind).toBe("adjusted");
    if (feedback.kind === "adjusted") {
      expect(feedback.message).toContain("#cccccc");
      expect(feedback.message).toContain(feedback.suggestion);
      expect(feedback.message).toContain("4.5:1");
    }
  });

  it("judges the text colour against the chosen background", () => {
    const onWhite = colorsFeedback({ ...none, textColor: "#bbbbbb" });
    expect(onWhite.textColor.kind).toBe("adjusted");
    const onDark = colorsFeedback({
      ...none,
      backgroundColor: "#101820",
      textColor: "#f5f5f5",
    });
    expect(onDark.textColor.kind).toBe("ok");
  });

  it("confirms a background, and never changes it", () => {
    for (const bg of ["#fffbe6", "#101820", "#777777"]) {
      const result = colorsFeedback({ ...none, backgroundColor: bg });
      expect(result.backgroundColor.kind, bg).toBe("ok");
    }
  });

  it("agrees with colorFeedback for the primary alone", () => {
    for (const hex of ["#1d4ed8", "#ffeb3b", "red", ""]) {
      expect(colorsFeedback({ ...none, brandColor: hex }).brandColor).toEqual(
        colorFeedback(hex),
      );
    }
  });
});

describe("the theme in the draft", () => {
  it("starts as light, and reads old answers (no theme) as light", () => {
    expect(emptyDraft().brand.theme).toBe("light");
    expect(draftOf(minimal).brand.theme).toBe("light");
  });

  it("leaves light out of the answers, and keeps dark and both", () => {
    const draft = draftOf(minimalContact);
    const light = draftToAnswers(draft);
    expect(light.ok && light.answers.brand).not.toHaveProperty("theme");
    for (const theme of ["dark", "both"] as const) {
      draft.brand.theme = theme;
      const result = draftToAnswers(draft);
      expect(result.ok && result.answers.brand.theme).toBe(theme);
      expect(result.ok && answersToDraft(result.answers).brand.theme).toBe(
        theme,
      );
    }
  });

  it("labels the field for the error summary", () => {
    expect(fieldLabel("brand.theme")).toBe("Theme");
  });
});

describe("feedback follows the theme", () => {
  const none = {
    brandColor: "",
    secondaryColor: "",
    backgroundColor: "",
    textColor: "",
  };
  it("judges a dark grey as readable on light and as hard to read on dark", () => {
    const input = { ...none, secondaryColor: "#4b5563" };
    expect(colorsFeedback(input).secondaryColor.kind).toBe("ok");
    expect(colorsFeedback(input, "light").secondaryColor.kind).toBe("ok");
    expect(colorsFeedback(input, "dark").secondaryColor.kind).toBe("adjusted");
  });

  it("judges the colours for the light theme when the theme is both", () => {
    const input = { ...none, secondaryColor: "#4b5563" };
    expect(colorsFeedback(input, "both")).toEqual(
      colorsFeedback(input, "light"),
    );
  });
});

describe("the uploaded logo in the draft", () => {
  const logo = {
    url: "https://files.example/logo.png",
    width: 640,
    height: 200,
    icon: { url: "https://files.example/icon.png", width: 192, height: 192 },
  };

  it("starts with none, and leaves it out of the answers", () => {
    expect(emptyDraft().brand.logo).toBeNull();
    const result = draftToAnswers(draftOf(minimalContact));
    expect(result.ok && result.answers.brand).not.toHaveProperty("logo");
  });

  it("goes into the answers and back into the draft", () => {
    const draft = draftOf(minimalContact);
    draft.brand.logo = logo;
    const result = draftToAnswers(draft);
    expect(result.ok && result.answers.brand.logo).toEqual(logo);
    expect(result.ok && answersToDraft(result.answers).brand.logo).toEqual(
      logo,
    );
  });
});

// P10.2: the template the person picked in the brand step.
describe("the template choice", () => {
  it("starts on the default template and leaves it out of the answers", () => {
    const draft = emptyDraft();
    expect(draft.brand.template).toBe("essential");
    expect(stepInput("brand", draft)).not.toHaveProperty("template");
  });

  it("writes another template into the brand answers and reads it back", () => {
    const draft = emptyDraft();
    draft.brand.fontMood = "classic";
    draft.brand.template = "heritage";
    const brand = stepInput("brand", draft) as { template?: string };
    expect(brand.template).toBe("heritage");
    const back = answersToDraft(
      questionnaireAnswersSchema.parse({
        ...bakery,
        brand: { ...bakery.brand, template: "heritage" },
      }),
    );
    expect(back.brand.template).toBe("heritage");
    expect(
      answersToDraft(questionnaireAnswersSchema.parse(bakery)).brand.template,
    ).toBe("essential");
  });
});

describe("the booking and shop links in the draft (P3.24)", () => {
  const withGoals = (goals: QuestionnaireDraft["audience"]["goals"]) => {
    const draft = draftOf(minimalContact);
    draft.audience.goals = goals;
    draft.audience.bookingLink = "https://book.example/visit";
    draft.audience.shopLink = "https://shop.example/";
    return draft;
  };

  it("an empty draft has empty links", () => {
    expect(emptyDraft().audience).toMatchObject({
      bookingLink: "",
      shopLink: "",
    });
  });

  it("a link counts only while its own goal is ticked", () => {
    const only = (goals: QuestionnaireDraft["audience"]["goals"]) =>
      stepInput("audience", withGoals(goals)) as Record<string, unknown>;
    expect(only(["book"])).toMatchObject({ bookingLink: expect.any(String) });
    expect(only(["book"])).not.toHaveProperty("shopLink");
    expect(only(["buy"])).toMatchObject({ shopLink: expect.any(String) });
    expect(only(["buy"])).not.toHaveProperty("bookingLink");
    expect(only(["enquire"])).not.toHaveProperty("bookingLink");
    expect(only(["enquire"])).not.toHaveProperty("shopLink");
    expect(only(["book", "buy"])).toMatchObject({
      bookingLink: expect.any(String),
      shopLink: expect.any(String),
    });
  });

  it("an empty or blank link is absent, never an empty string", () => {
    const draft = withGoals(["book"]);
    draft.audience.bookingLink = "   ";
    expect(stepInput("audience", draft)).not.toHaveProperty("bookingLink");
  });

  it("round-trips answers with links and keeps a link of a goal that is ticked", () => {
    const fixture = {
      ...minimalContact,
      audience: {
        ...minimalContact.audience,
        goals: ["book", "buy"],
        bookingLink: "https://book.example/visit",
        shopLink: "https://shop.example/",
      },
    };
    expect(draftToAnswers(draftOf(fixture))).toEqual({
      ok: true,
      answers: answers(fixture),
    });
  });

  it("saving drops the link of a goal that is no longer ticked", () => {
    const result = draftToAnswers(withGoals(["enquire"]));
    expect(result.ok && result.answers.audience).not.toHaveProperty(
      "bookingLink",
    );
    expect(result.ok && result.answers.audience).not.toHaveProperty("shopLink");
  });

  it("refuses an address that is not https, with words for it", () => {
    for (const bad of ["http://book.example/", "javascript:alert(1)", "oops"]) {
      const draft = withGoals(["book"]);
      draft.audience.bookingLink = bad;
      const result = validateStep("audience", draft);
      expect(result.ok).toBe(false);
      expect(!result.ok && result.errors["audience.bookingLink"]).toBe(
        FIELD_ERRORS["audience.bookingLink"]?.invalid,
      );
    }
    const shop = withGoals(["buy"]);
    shop.audience.shopLink = "ftp://shop.example/";
    const result = validateStep("audience", shop);
    expect(!result.ok && result.errors["audience.shopLink"]).toBe(
      FIELD_ERRORS["audience.shopLink"]?.invalid,
    );
  });

  it("does not check a link of a goal that is not ticked", () => {
    const draft = withGoals(["enquire"]);
    draft.audience.bookingLink = "not a link";
    expect(validateStep("audience", draft).ok).toBe(true);
  });

  it("an empty link is fine: the link is optional", () => {
    const draft = withGoals(["book"]);
    draft.audience.bookingLink = "";
    expect(validateStep("audience", draft).ok).toBe(true);
  });
});

describe("the proof step in the draft (P3.25a)", () => {
  const blank = () => draftOf(minimalContact);
  const input = (draft: QuestionnaireDraft) =>
    stepInput("proof", draft) as Record<string, unknown>;

  it("starts empty, and an empty step gives no proof at all", () => {
    expect(emptyDraft().proof).toEqual({
      difference: "",
      qualifications: "",
      yearsTrading: "",
      reviews: [],
      reviewsAgreed: false,
      photos: [],
    });
    expect(input(blank())).toEqual({});
    const result = draftToAnswers(blank());
    expect(result.ok && result.answers).not.toHaveProperty("proof");
  });

  it("round-trips answers with proof, reviews word for word", () => {
    const fixture = answers(proofFixture);
    expect(draftToAnswers(answersToDraft(fixture))).toEqual({
      ok: true,
      answers: fixture,
    });
    const draft = answersToDraft(fixture);
    expect(draft.proof.yearsTrading).toBe("12");
    expect(draft.proof.reviews[0]).toMatchObject({
      quote: "The best sourdough in Bristol.\nWorth the queue.",
      name: "Sam Lee",
      role: "Regular customer",
    });
    expect(draft.proof.reviewsAgreed).toBe(true);
  });

  it("reads answers saved without the proof step as an empty one", () => {
    expect(draftOf(bakery).proof).toEqual(emptyDraft().proof);
    expect(draftToAnswers(draftOf(bakery))).toEqual({
      ok: true,
      answers: answers({
        ...bakery,
        brand: { ...bakery.brand, logoUrl: undefined },
      }),
    });
  });

  it("trims text, leaves empty fields out and turns the years into a number", () => {
    const draft = blank();
    draft.proof.difference = "  Our own flour.  ";
    draft.proof.qualifications = "   ";
    draft.proof.yearsTrading = " 7 ";
    expect(input(draft)).toEqual({
      difference: "Our own flour.",
      yearsTrading: 7,
    });
  });

  it("keeps a review's words exactly, apart from the outer spaces", () => {
    const draft = blank();
    draft.proof.reviews = [
      {
        key: 1,
        quote: "  Good,  really good!\n\nAnd fast.  ",
        name: " Ann ",
        role: "",
      },
    ];
    draft.proof.reviewsAgreed = true;
    expect(input(draft)).toEqual({
      reviews: [{ quote: "Good,  really good!\n\nAnd fast.", name: "Ann" }],
      reviewsAgreed: true,
    });
  });

  it("ignores a review row that was left completely blank", () => {
    const draft = blank();
    draft.proof.reviews = [{ key: 1, quote: " ", name: "", role: "" }];
    draft.proof.reviewsAgreed = true;
    // No review, so no confirmation is stored either.
    expect(input(draft)).toEqual({});
    expect(validateStep("proof", draft).ok).toBe(true);
  });

  it("needs the confirmation as soon as there is a review, at its own field", () => {
    const draft = blank();
    draft.proof.reviews = [{ key: 1, quote: "Lovely", name: "Jo", role: "" }];
    const result = validateStep("proof", draft);
    expect(!result.ok && result.errors).toEqual({
      "proof.reviewsAgreed": expect.stringContaining("agreed"),
    });
    draft.proof.reviewsAgreed = true;
    expect(validateStep("proof", draft).ok).toBe(true);
  });

  it("puts a half-filled review's error at that review's field", () => {
    const draft = blank();
    draft.proof.reviews = [
      { key: 1, quote: "Lovely", name: "Jo", role: "" },
      { key: 2, quote: "Great", name: "", role: "" },
      { key: 3, quote: "", name: "Al", role: "" },
    ];
    draft.proof.reviewsAgreed = true;
    const result = validateStep("proof", draft);
    expect(!result.ok && Object.keys(result.errors)).toEqual([
      "proof.reviews.1.name",
      "proof.reviews.2.quote",
    ]);
    expect(fieldLabel("proof.reviews.1.name")).toBe("Review 2 name");
    expect(fieldLabel("proof.reviews.2.quote")).toBe("Review 3 quote");
  });

  it("says in words when the years or a text is wrong", () => {
    const draft = blank();
    for (const years of ["abc", "0", "2.5", "201"]) {
      draft.proof.yearsTrading = years;
      const result = validateStep("proof", draft);
      expect(!result.ok && result.errors["proof.yearsTrading"], years).toMatch(
        /whole number/i,
      );
    }
    draft.proof.yearsTrading = "";
    draft.proof.difference = "a".repeat(QUESTIONNAIRE_LIMITS.difference + 1);
    const result = validateStep("proof", draft);
    expect(!result.ok && Object.keys(result.errors)).toEqual([
      "proof.difference",
    ]);
    expect(fieldLabel("proof.difference")).not.toBe("proof.difference");
    expect(fieldLabel("proof.qualifications")).not.toBe("proof.qualifications");
    expect(fieldLabel("proof.yearsTrading")).not.toBe("proof.yearsTrading");
    expect(fieldLabel("proof.reviewsAgreed")).not.toBe("proof.reviewsAgreed");
  });

  it("does not change the draft it reads", () => {
    const draft = answersToDraft(answers(proofFixture));
    const before = structuredClone(draft);
    validateStep("proof", draft);
    draftToAnswers(draft);
    expect(draft).toEqual(before);
  });
});

describe("the photos in the draft (P3.25b)", () => {
  const photo = {
    url: "https://media.example/p/1.png",
    width: 800,
    height: 600,
    alt: "The shop front",
  };
  const withPhotos = (photos: { alt: string }[]) => {
    const draft = emptyDraft();
    draft.proof.photos = photos.map((p, i) => ({
      key: i + 1,
      ...photo,
      ...p,
    }));
    return draft;
  };

  it("round-trips answers with photos, and gives each a stable key", () => {
    const fixture = questionnaireAnswersSchema.parse({
      ...proofFixture,
      proof: { ...proofFixture.proof, photos: [photo, { ...photo, alt: "B" }] },
    });
    const draft = answersToDraft(fixture);
    expect(draft.proof.photos.map((p) => p.key)).toEqual([1, 2]);
    expect(draftToAnswers(draft)).toEqual({ ok: true, answers: fixture });
  });

  it("gives no photos key when there are none", () => {
    expect(stepInput("proof", emptyDraft())).not.toHaveProperty("photos");
  });

  it("trims the description, and a photo with none blocks the step at that photo", () => {
    expect(
      (
        stepInput("proof", withPhotos([{ alt: "  Front  " }])) as {
          photos: { alt: string }[];
        }
      ).photos[0]?.alt,
    ).toBe("Front");
    const result = validateStep(
      "proof",
      withPhotos([{ alt: "A" }, { alt: "  " }]),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors)).toEqual(["proof.photos.1.alt"]);
    expect(result.errors["proof.photos.1.alt"]).toBe(
      errorMessage("proof.photos.alt", "required"),
    );
    expect(fieldLabel("proof.photos.1.alt")).toBe("Photo 2 description");
  });
});
