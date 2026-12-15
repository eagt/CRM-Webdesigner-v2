import { describe, expect, it } from "vitest";
import {
  DEFAULT_TEMPLATE,
  findTemplate,
  questionnaireAnswersSchema,
  starterSpec,
  templateForAnswers,
  TEMPLATES,
} from "@/spec";
import bakery from "../fixtures/questionnaire/bakery.json";

// P10.2: the questionnaire may name a template (`brand.template`, optional).

const input = {
  siteId: "pending",
  now: "2026-12-15T10:00:00.000Z",
  updatedBy: "user_1",
};
const withTemplate = (template: unknown) =>
  questionnaireAnswersSchema.parse({
    ...bakery,
    brand: {
      ...bakery.brand,
      // An absent answer has no key (the draft leaves it out).
      ...(template === undefined ? {} : { template }),
    },
  });

describe("brand.template", () => {
  it("is optional: the bakery answers stay valid and stored answers parse as before", () => {
    expect(questionnaireAnswersSchema.safeParse(bakery).success).toBe(true);
  });

  it("accepts every template id", () => {
    for (const template of TEMPLATES) {
      expect(
        questionnaireAnswersSchema.safeParse({
          ...bakery,
          brand: { ...bakery.brand, template: template.id },
        }).success,
      ).toBe(true);
    }
  });

  it("rejects text that is not an id", () => {
    for (const bad of ["", "Heritage", "a b", "x".repeat(41)]) {
      expect(
        questionnaireAnswersSchema.safeParse({
          ...bakery,
          brand: { ...bakery.brand, template: bad },
        }).success,
        bad,
      ).toBe(false);
    }
  });
});

describe("templateForAnswers", () => {
  it("is the named template, the default when none is named, and the default for an unknown id", () => {
    expect(templateForAnswers(withTemplate("heritage"))).toBe(
      findTemplate("heritage"),
    );
    expect(templateForAnswers(withTemplate(undefined))).toBe(DEFAULT_TEMPLATE);
    expect(templateForAnswers(withTemplate("not-a-template"))).toBe(
      DEFAULT_TEMPLATE,
    );
  });
});

describe("starterSpec with the named template", () => {
  it("builds from the answers' template", () => {
    const spec = starterSpec(withTemplate("quiet"), input);
    expect(spec.design.template).toBe("quiet");
    expect(spec.design.tokens.radius).toBe(
      findTemplate("quiet")!.tokens.radius,
    );
  });

  it("lets an explicit template win over the answers", () => {
    const spec = starterSpec(withTemplate("quiet"), {
      ...input,
      template: findTemplate("studio")!,
    });
    expect(spec.design.template).toBe("studio");
  });

  it("builds from the default when the answers name none", () => {
    expect(starterSpec(withTemplate(undefined), input).design.template).toBe(
      "essential",
    );
  });
});
