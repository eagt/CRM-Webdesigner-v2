import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AUDIENCE_GOALS,
  brandStepSchema,
  businessStepSchema,
  CURATED_FONTS,
  FONT_MOODS,
  fontPairingsByMood,
  PAGE_OPTIONS,
  pagesStepSchema,
  proofStepSchema,
  QUESTIONNAIRE_ANSWERS_VERSION,
  QUESTIONNAIRE_LIMITS,
  QUESTIONNAIRE_STEPS,
  questionnaireAnswersSchema,
  questionnaireStepSchemas,
  resolveFontChoice,
  servicesStepSchema,
  siteSpecSchema,
  TONE_VOICES,
  type QuestionnaireAnswers,
} from "@/spec";
import { at, validSpec } from "./helpers";
import bakery from "../fixtures/questionnaire/bakery.json";
import minimal from "../fixtures/questionnaire/minimal.json";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// The tests edit arbitrary JSON paths of the answers, so the edit takes loose JSON.
type LooseJson = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- see above

/** `bakery` with one edit, as plain JSON. */
function edited(edit: (answers: LooseJson) => void) {
  const copy = clone(bakery) as LooseJson;
  edit(copy);
  return copy;
}

describe("questionnaire answers schema", () => {
  it("accepts the full and the minimal answers unchanged", () => {
    for (const answers of [bakery, minimal]) {
      const parsed = questionnaireAnswersSchema.parse(answers);
      expect(parsed).toEqual(answers);
    }
  });

  it("is plain JSON, so it fits source.questionnaireAnswers", () => {
    for (const answers of [bakery, minimal]) {
      const parsed = questionnaireAnswersSchema.parse(answers);
      expect(z.record(z.string(), z.json()).safeParse(parsed).success).toBe(
        true,
      );
      expect(JSON.parse(JSON.stringify(parsed))).toEqual(parsed);
    }
  });

  it("can be stored in a spec's source without changing the spec schema", () => {
    // The stored field is still an open JSON object (P3.2 decides more).
    const spec = validSpec();
    at(spec, "source").questionnaireAnswers =
      questionnaireAnswersSchema.parse(bakery);
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it("has one step schema per step, in the order a person sees them", () => {
    expect(QUESTIONNAIRE_STEPS).toEqual([
      "business",
      "services",
      "audience",
      "tone",
      "pages",
      "proof",
      "brand",
    ]);
    expect(Object.keys(questionnaireStepSchemas)).toEqual([
      ...QUESTIONNAIRE_STEPS,
    ]);
    expect(Object.keys(questionnaireAnswersSchema.shape)).toEqual([
      "answersVersion",
      ...QUESTIONNAIRE_STEPS,
    ]);
  });

  it("is strict: unknown keys fail at every level", () => {
    expect(
      questionnaireAnswersSchema.safeParse({ ...clone(bakery), extra: 1 })
        .success,
    ).toBe(false);
    for (const step of QUESTIONNAIRE_STEPS) {
      const answers = edited((a) => {
        a[step] ??= {}; // the optional proof step is absent from the fixture
        a[step].surprise = true;
      });
      const result = questionnaireAnswersSchema.safeParse(answers);
      expect(result.success, step).toBe(false);
    }
    const service = edited((a) => {
      a.services.items[0].price = 5;
    });
    expect(questionnaireAnswersSchema.safeParse(service).success).toBe(false);
  });

  it("needs the right answers version", () => {
    expect(QUESTIONNAIRE_ANSWERS_VERSION).toBe(1);
    for (const version of [0, 2, "1", undefined]) {
      const answers = edited((a) => {
        a.answersVersion = version;
      });
      expect(questionnaireAnswersSchema.safeParse(answers).success).toBe(false);
    }
  });

  it("reports a missing step at that step's path (the optional proof step may be missing)", () => {
    for (const step of QUESTIONNAIRE_STEPS.filter((s) => s !== "proof")) {
      const answers = edited((a) => {
        delete a[step];
      });
      const result = questionnaireAnswersSchema.safeParse(answers);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual([step]);
    }
  });

  it("does not parse a mutation of its input", () => {
    const input = clone(bakery);
    questionnaireAnswersSchema.parse(input);
    expect(input).toEqual(bakery);
  });
});

describe("business step", () => {
  const base = clone(bakery.business);
  const check = (patch: Record<string, unknown>) =>
    businessStepSchema.safeParse({ ...base, ...patch });

  it("needs a name, a description and a language", () => {
    for (const key of ["name", "description", "language"]) {
      const value: Record<string, unknown> = clone(base);
      delete value[key];
      expect(businessStepSchema.safeParse(value).success, key).toBe(false);
    }
  });

  it("trims text and rejects blank required text", () => {
    expect(check({ name: "  Ash  " }).data?.name).toBe("Ash");
    expect(check({ name: "   " }).success).toBe(false);
    expect(check({ name: "" }).success).toBe(false);
    expect(check({ description: "\n\t" }).success).toBe(false);
  });

  it("enforces the length limits exactly", () => {
    const { name, tagline, description, location } = QUESTIONNAIRE_LIMITS;
    expect(check({ name: "a".repeat(name) }).success).toBe(true);
    expect(check({ name: "a".repeat(name + 1) }).success).toBe(false);
    expect(check({ tagline: "a".repeat(tagline + 1) }).success).toBe(false);
    expect(check({ description: "a".repeat(description) }).success).toBe(true);
    expect(check({ description: "a".repeat(description + 1) }).success).toBe(
      false,
    );
    expect(check({ location: "a".repeat(location + 1) }).success).toBe(false);
  });

  it("keeps optional text absent or non-empty, never an empty string", () => {
    for (const key of ["tagline", "location", "email", "phone"]) {
      expect(check({ [key]: "" }).success, key).toBe(false);
      const value: Record<string, unknown> = clone(base);
      delete value[key];
      expect(businessStepSchema.safeParse(value).success, key).toBe(true);
    }
  });

  it("checks the email, the phone number and the language", () => {
    expect(check({ email: "a@b.co" }).success).toBe(true);
    for (const email of ["a@b", "a b@c.co", "@c.co", "plain"]) {
      expect(check({ email }).success, email).toBe(false);
    }
    for (const phone of [
      "+44 117 496 0123",
      "(020) 7946-0000",
      "01632.960001",
    ]) {
      expect(check({ phone }).success, phone).toBe(true);
    }
    for (const phone of ["call me", "12", "+44 <script>"]) {
      expect(check({ phone }).success, phone).toBe(false);
    }
    expect(check({ language: "en-GB" }).success).toBe(true);
    for (const language of ["", "English", "e", "en_GB"]) {
      expect(check({ language }).success, language).toBe(false);
    }
  });

  it("keeps characters from other scripts and emoji in text", () => {
    const name = "Café Müller 東京 🥐";
    expect(check({ name }).data?.name).toBe(name);
  });
});

describe("services step", () => {
  const service = (n: number) => ({ name: `Service ${n}` });

  it("needs between 1 and 8 services", () => {
    const max = QUESTIONNAIRE_LIMITS.services;
    expect(max).toBe(8);
    expect(servicesStepSchema.safeParse({ items: [] }).success).toBe(false);
    expect(servicesStepSchema.safeParse({ items: [service(1)] }).success).toBe(
      true,
    );
    const many = (n: number) => ({
      items: Array.from({ length: n }, (_, i) => service(i)),
    });
    expect(servicesStepSchema.safeParse(many(max)).success).toBe(true);
    expect(servicesStepSchema.safeParse(many(max + 1)).success).toBe(false);
  });

  it("needs a name; a description is optional but never empty", () => {
    expect(servicesStepSchema.safeParse({ items: [{}] }).success).toBe(false);
    expect(
      servicesStepSchema.safeParse({ items: [{ name: " " }] }).success,
    ).toBe(false);
    expect(
      servicesStepSchema.safeParse({ items: [{ name: "a", description: "" }] })
        .success,
    ).toBe(false);
    expect(
      servicesStepSchema.safeParse({
        items: [{ name: "a", description: "b".repeat(600) }],
      }).success,
    ).toBe(true);
    expect(
      servicesStepSchema.safeParse({
        items: [{ name: "a", description: "b".repeat(601) }],
      }).success,
    ).toBe(false);
  });

  it("reports the failing item at its position", () => {
    const result = servicesStepSchema.safeParse({
      items: [{ name: "ok" }, { name: "" }],
    });
    expect(result.error?.issues[0]?.path).toEqual(["items", 1, "name"]);
  });
});

describe("audience and tone steps", () => {
  it("accept every goal and every voice, and nothing else", () => {
    const audience = (goals: unknown) =>
      questionnaireStepSchemas.audience.safeParse({
        description: "People",
        goals,
      }).success;
    for (const goal of AUDIENCE_GOALS) {
      expect(audience([goal])).toBe(true);
    }
    expect(audience([...AUDIENCE_GOALS])).toBe(true);
    expect(audience(["dance"])).toBe(false);
    expect(audience([])).toBe(false);
    expect(audience(["buy", "buy"])).toBe(false);
    expect(audience("buy")).toBe(false);
    const tone = (voices: unknown, extra: object = {}) =>
      questionnaireStepSchemas.tone.safeParse({ voices, ...extra }).success;
    for (const voice of TONE_VOICES) {
      expect(tone([voice])).toBe(true);
    }
    expect(tone([...TONE_VOICES])).toBe(true);
    expect(tone(["rude"])).toBe(false);
    expect(tone([])).toBe(false);
    expect(tone(["warm", "warm"])).toBe(false);
    expect(tone("warm")).toBe(false);
    expect(tone(["warm"], { notes: "" })).toBe(false);
  });
});

describe("pages step", () => {
  it("always includes the home page, once per page", () => {
    expect(pagesStepSchema.safeParse({ wanted: ["home"] }).success).toBe(true);
    expect(
      pagesStepSchema.safeParse({ wanted: [...PAGE_OPTIONS] }).success,
    ).toBe(true);
    expect(pagesStepSchema.safeParse({ wanted: [] }).success).toBe(false);
    expect(pagesStepSchema.safeParse({ wanted: ["about"] }).success).toBe(
      false,
    );
    expect(
      pagesStepSchema.safeParse({ wanted: ["home", "home"] }).success,
    ).toBe(false);
    expect(
      pagesStepSchema.safeParse({ wanted: ["home", "blog"] }).success,
    ).toBe(false);
  });
});

describe("brand step", () => {
  const check = (value: Record<string, unknown>) =>
    brandStepSchema.safeParse({ fontMood: "modern", ...value });

  it("needs only a font mood", () => {
    expect(brandStepSchema.safeParse({}).success).toBe(false);
    for (const mood of FONT_MOODS) {
      expect(brandStepSchema.safeParse({ fontMood: mood }).success).toBe(true);
    }
    expect(check({ fontMood: "wild" }).success).toBe(false);
  });

  it("takes a six-digit hex colour, or none", () => {
    for (const brandColor of ["#1a73e8", "#FFFFFF", "#000000"]) {
      expect(check({ brandColor }).success, brandColor).toBe(true);
    }
    for (const brandColor of [
      "",
      "1a73e8",
      "#fff",
      "#12345g",
      "red",
      "#1a73e8 ",
    ]) {
      expect(check({ brandColor }).success, brandColor).toBe(false);
    }
  });

  it("takes the secondary, background and text colours the same way, each optional", () => {
    for (const key of ["secondaryColor", "backgroundColor", "textColor"]) {
      for (const value of ["#1a73e8", "#FFFFFF", "#000000"]) {
        expect(check({ [key]: value }).success, `${key} ${value}`).toBe(true);
      }
      for (const value of ["", "1a73e8", "#fff", "red", "#1a73e8 "]) {
        expect(check({ [key]: value }).success, `${key} ${value}`).toBe(false);
      }
    }
    expect(
      check({
        brandColor: "#1a73e8",
        secondaryColor: "#444444",
        backgroundColor: "#fffbe6",
        textColor: "#111111",
      }).success,
    ).toBe(true);
  });

  // The form no longer asks for it (P3.22); answers saved before still have it.
  it("still takes the old logo link of saved answers: an http(s) address, nothing else", () => {
    expect(check({ logoUrl: "https://a.example/logo.svg" }).success).toBe(true);
    expect(check({ logoUrl: "http://a.example/logo.svg" }).success).toBe(true);
    for (const logoUrl of [
      "",
      "logo.png",
      "/media/logo.png",
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "ftp://a.example/logo.png",
    ]) {
      expect(check({ logoUrl }).success, logoUrl).toBe(false);
    }
    expect(
      check({ logoUrl: `https://a.example/${"a".repeat(2100)}` }).success,
    ).toBe(false);
  });

  it("takes a font name the token rule allows, and refuses anything that could break a stylesheet", () => {
    for (const fontName of ["Inter", "Source Sans 3", "m plus 1p", "My-Font"]) {
      expect(check({ fontName }).success, fontName).toBe(true);
    }
    for (const fontName of [
      "",
      "Inter; color:red",
      "a{b}",
      '"Inter"',
      "../x",
      "-Inter",
      "x".repeat(65),
    ]) {
      expect(check({ fontName }).success, fontName).toBe(false);
    }
  });
});

describe("resolveFontChoice (the named font)", () => {
  it("uses the mood's first pairing when no name is given", () => {
    for (const mood of FONT_MOODS) {
      const choice = resolveFontChoice({ fontMood: mood });
      expect(choice.kind).toBe("none");
      expect(choice.fallback).toBe(fontPairingsByMood(mood)[0]);
    }
    expect(resolveFontChoice({ fontMood: "modern", fontName: "  " }).kind).toBe(
      "none",
    );
  });

  it("finds a listed font whatever the case or spacing, and gives its canonical name", () => {
    const choice = resolveFontChoice({
      fontMood: "classic",
      fontName: "  playfair   DISPLAY ",
    });
    expect(choice.kind).toBe("curated");
    if (choice.kind === "curated") {
      expect(choice.font.family).toBe("Playfair Display");
      expect(choice.suitsMood).toBe(true);
    }
  });

  it("says when a listed font is not usually of the chosen mood", () => {
    const choice = resolveFontChoice({
      fontMood: "playful",
      fontName: "Playfair Display",
    });
    expect(choice.kind === "curated" && choice.suitsMood).toBe(false);
  });

  it("falls back to the mood's pairing for a name that is not listed", () => {
    const choice = resolveFontChoice({
      fontMood: "playful",
      fontName: "Comic Sans MS",
    });
    expect(choice).toMatchObject({
      kind: "unlisted",
      name: "Comic Sans MS",
      fallback: fontPairingsByMood("playful")[0],
    });
  });

  it("resolves every listed family to itself", () => {
    for (const font of CURATED_FONTS) {
      const choice = resolveFontChoice({
        fontMood: "modern",
        fontName: font.family.toUpperCase(),
      });
      expect(choice.kind === "curated" && choice.font.family).toBe(font.family);
    }
  });
});

describe("answers are typed", () => {
  it("infers the shape the AI task will read", () => {
    const answers: QuestionnaireAnswers = questionnaireAnswersSchema.parse(
      clone(minimal),
    );
    expect(answers.pages.wanted[0]).toBe("home");
    expect(answers.brand.brandColor).toBeUndefined();
  });
});

describe("audience goals in stored answers", () => {
  it("reads answers saved with one goal as a list of one", () => {
    const stored = clone(minimal) as LooseJson;
    stored.audience = { description: "People", goal: "enquire" };
    const result = questionnaireAnswersSchema.safeParse(stored);
    expect(result.success && result.data.audience.goals).toEqual(["enquire"]);
    expect(result.success && "goal" in result.data.audience).toBe(false);
  });

  it("keeps the order of several goals, the first being the main one", () => {
    const stored = clone(bakery) as LooseJson;
    stored.audience.goals = ["book", "enquire", "buy"];
    const result = questionnaireAnswersSchema.safeParse(stored);
    expect(result.success && result.data.audience.goals).toEqual([
      "book",
      "enquire",
      "buy",
    ]);
  });

  it("refuses both fields, an empty list and a repeated goal", () => {
    const base = clone(bakery) as LooseJson;
    for (const audience of [
      { ...base.audience, goal: "buy" },
      { ...base.audience, goals: [] },
      { ...base.audience, goals: ["buy", "buy"] },
    ]) {
      expect(
        questionnaireAnswersSchema.safeParse({ ...base, audience }).success,
      ).toBe(false);
    }
  });
});

describe("tone voices in stored answers", () => {
  it("reads answers saved with one voice as a list of one", () => {
    const stored = clone(bakery) as LooseJson;
    stored.tone = { voice: "professional", notes: "Short." };
    const result = questionnaireAnswersSchema.safeParse(stored);
    expect(result.success && result.data.tone).toEqual({
      voices: ["professional"],
      notes: "Short.",
    });
  });

  it("keeps the order of several voices, the first matters most", () => {
    const stored = clone(bakery) as LooseJson;
    stored.tone.voices = ["playful", "warm"];
    const result = questionnaireAnswersSchema.safeParse(stored);
    expect(result.success && result.data.tone.voices).toEqual([
      "playful",
      "warm",
    ]);
  });

  it("refuses both fields, an empty list and a repeated voice", () => {
    const base = clone(bakery) as LooseJson;
    for (const tone of [
      { ...base.tone, voice: "warm" },
      { ...base.tone, voices: [] },
      { ...base.tone, voices: ["warm", "warm"] },
    ]) {
      expect(
        questionnaireAnswersSchema.safeParse({ ...base, tone }).success,
      ).toBe(false);
    }
  });
});

describe("proof step (P3.25a)", () => {
  const review = { quote: "Lovely bread.", name: "Sam Lee" };
  const L = QUESTIONNAIRE_LIMITS;

  it("accepts nothing at all: every answer is optional", () => {
    expect(proofStepSchema.safeParse({}).success).toBe(true);
  });

  it("accepts every answer, reviews word for word", () => {
    const full = {
      difference: "We mill our own flour.",
      qualifications: "Level 3 baking diploma",
      yearsTrading: 12,
      reviews: [
        {
          quote: "  Lovely bread.\nWould buy again.  ",
          name: "Sam",
          role: "Regular",
        },
      ],
      reviewsAgreed: true,
    };
    const parsed = proofStepSchema.parse(full);
    // Only the outer spaces go; the words and the line break stay.
    expect(parsed.reviews?.[0]?.quote).toBe("Lovely bread.\nWould buy again.");
    expect(parsed.reviews?.[0]?.role).toBe("Regular");
  });

  it("enforces the text limits exactly", () => {
    const edge = (key: "difference" | "qualifications", max: number) => {
      expect(
        proofStepSchema.safeParse({ [key]: "a".repeat(max) }).success,
      ).toBe(true);
      expect(
        proofStepSchema.safeParse({ [key]: "a".repeat(max + 1) }).success,
      ).toBe(false);
    };
    edge("difference", L.difference);
    edge("qualifications", L.qualifications);
    const one = (patch: object, ok: boolean) =>
      expect(
        proofStepSchema.safeParse({
          reviews: [{ ...review, ...patch }],
          reviewsAgreed: true,
        }).success,
      ).toBe(ok);
    one({ quote: "a".repeat(L.reviewQuote) }, true);
    one({ quote: "a".repeat(L.reviewQuote + 1) }, false);
    one({ name: "a".repeat(L.reviewName) }, true);
    one({ name: "a".repeat(L.reviewName + 1) }, false);
    one({ role: "a".repeat(L.reviewRole) }, true);
    one({ role: "a".repeat(L.reviewRole + 1) }, false);
  });

  it("needs a quote and a name for each review, and a role is optional but never empty", () => {
    const run = (r: object) =>
      proofStepSchema.safeParse({ reviews: [r], reviewsAgreed: true }).success;
    expect(run({ name: "Sam" })).toBe(false);
    expect(run({ quote: "Good" })).toBe(false);
    expect(run({ quote: "  ", name: "Sam" })).toBe(false);
    expect(run({ ...review, role: "" })).toBe(false);
    expect(run({ ...review, extra: 1 })).toBe(false);
  });

  it("takes between 1 and the limit of reviews", () => {
    const many = (n: number) => ({
      reviews: Array.from({ length: n }, () => review),
      reviewsAgreed: true,
    });
    expect(proofStepSchema.safeParse(many(L.reviews)).success).toBe(true);
    expect(proofStepSchema.safeParse(many(L.reviews + 1)).success).toBe(false);
    expect(proofStepSchema.safeParse(many(0)).success).toBe(false);
  });

  it("needs the person's confirmation that the customers agreed to be quoted", () => {
    const result = proofStepSchema.safeParse({ reviews: [review] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["reviewsAgreed"]);
    expect(
      proofStepSchema.safeParse({ reviews: [review], reviewsAgreed: false })
        .success,
    ).toBe(false);
    expect(
      proofStepSchema.safeParse({ reviews: [review], reviewsAgreed: true })
        .success,
    ).toBe(true);
  });

  it("takes whole years from 1 to 200", () => {
    const years = (yearsTrading: unknown) =>
      proofStepSchema.safeParse({ yearsTrading }).success;
    expect(years(1)).toBe(true);
    expect(years(200)).toBe(true);
    expect(years(0)).toBe(false);
    expect(years(201)).toBe(false);
    expect(years(2.5)).toBe(false);
    expect(years("12")).toBe(false);
  });

  it("is strict and keeps optional text absent or non-empty", () => {
    expect(proofStepSchema.safeParse({ nope: 1 }).success).toBe(false);
    expect(proofStepSchema.safeParse({ difference: "" }).success).toBe(false);
    expect(proofStepSchema.safeParse({ qualifications: "   " }).success).toBe(
      false,
    );
  });

  it("is optional in the answers: answers saved without it still read and parse unchanged", () => {
    expect("proof" in bakery).toBe(false);
    expect(questionnaireAnswersSchema.parse(bakery)).toEqual(bakery);
    const withProof = {
      ...clone(bakery),
      proof: { difference: "Our own flour." },
    };
    expect(questionnaireAnswersSchema.parse(withProof).proof?.difference).toBe(
      "Our own flour.",
    );
  });

  it("reports a problem inside the answers at its path, and fits a spec's source", () => {
    const bad = { ...clone(bakery), proof: { reviews: [review] } };
    const result = questionnaireAnswersSchema.safeParse(bad);
    expect(result.error?.issues[0]?.path).toEqual(["proof", "reviewsAgreed"]);
    const spec = validSpec();
    at(spec, "source").questionnaireAnswers = {
      ...clone(bakery),
      proof: { yearsTrading: 3 },
    };
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
    at(spec, "source").questionnaireAnswers = bad;
    expect(siteSpecSchema.safeParse(spec).success).toBe(false);
  });
});

describe("proof photos (P3.25b)", () => {
  const L = QUESTIONNAIRE_LIMITS;
  const photo = {
    url: "https://example.supabase.co/storage/v1/object/public/media/org/o/company/c/client-photo/1/photo.png",
    width: 800,
    height: 600,
    alt: "The shop front at dawn",
  };

  it("accepts photos, each with its own alt text", () => {
    const parsed = proofStepSchema.parse({ photos: [photo, photo] });
    expect(parsed.photos).toHaveLength(2);
    expect(parsed.photos?.[0]?.alt).toBe("The shop front at dawn");
  });

  it("needs alt text on every photo", () => {
    for (const alt of [undefined, "", "   "]) {
      const { alt: _alt, ...rest } = photo;
      void _alt;
      const result = proofStepSchema.safeParse({
        photos: [alt === undefined ? rest : { ...photo, alt }],
      });
      expect(result.success, String(alt)).toBe(false);
      expect(result.error?.issues[0]?.path.slice(0, 3)).toEqual([
        "photos",
        0,
        "alt",
      ]);
    }
  });

  it("limits the alt text, the number of photos and the picture's size", () => {
    const one = (patch: object) =>
      proofStepSchema.safeParse({ photos: [{ ...photo, ...patch }] }).success;
    expect(one({ alt: "a".repeat(L.photoAlt) })).toBe(true);
    expect(one({ alt: "a".repeat(L.photoAlt + 1) })).toBe(false);
    expect(one({ width: 0 })).toBe(false);
    expect(one({ height: 10001 })).toBe(false);
    expect(one({ url: "javascript:alert(1)" })).toBe(false);
    const many = (n: number) => ({ photos: Array(n).fill(photo) });
    expect(L.photos).toBe(6);
    expect(proofStepSchema.safeParse(many(L.photos)).success).toBe(true);
    expect(proofStepSchema.safeParse(many(L.photos + 1)).success).toBe(false);
    expect(proofStepSchema.safeParse(many(0)).success).toBe(false);
  });

  it("refuses a photo key it does not know", () => {
    expect(
      proofStepSchema.safeParse({ photos: [{ ...photo, nope: 1 }] }).success,
    ).toBe(false);
  });

  it("leaves answers saved without photos, and the reviews, unchanged", () => {
    const withProof = {
      ...clone(bakery),
      proof: { difference: "Our own flour." },
    };
    expect(questionnaireAnswersSchema.parse(withProof).proof).toEqual({
      difference: "Our own flour.",
    });
    const both = {
      ...clone(bakery),
      proof: {
        reviews: [{ quote: "Lovely.", name: "Sam" }],
        reviewsAgreed: true,
        photos: [photo],
      },
    };
    const parsed = questionnaireAnswersSchema.parse(both);
    expect(parsed.proof?.reviews).toHaveLength(1);
    expect(parsed.proof?.photos).toHaveLength(1);
  });
});
