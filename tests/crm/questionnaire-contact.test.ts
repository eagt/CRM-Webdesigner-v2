import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  answersToDraft,
  draftToAnswers,
  emptyDraft,
  validateStep,
} from "@/crm/questionnaire/draft";
import { submittedAnswersSchema } from "@/crm/questionnaire/contact";
import { FIELD_ERRORS, FIELDS } from "@/crm/questionnaire/strings";
import { submitClientAnswers } from "@/crm/client-questionnaire";
import { saveAnswersFor } from "@/crm/edit-answers";
import { runGeneration } from "@/crm/generation/run";
import { generationRequestSchema } from "@/crm/generation/types";
import {
  questionnaireAnswersSchema,
  questionnaireSource,
  readQuestionnaireAnswers,
} from "@/spec";
import minimal from "../fixtures/questionnaire/minimal.json";
import minimalContact from "../fixtures/questionnaire/minimal-contact.json";

// P3.23: a new or edited questionnaire needs an email or a phone number.
// Answers saved before (the `minimal` fixture) are still read.

const ID = "11111111-1111-4111-8111-111111111111";

const withBusiness = (extra: Record<string, string>) => ({
  ...minimal,
  business: { ...minimal.business, ...extra },
});

const REFUSED: [string, unknown][] = [
  ["neither an email nor a phone number", minimal],
  ["a location alone", withBusiness({ location: "Bristol" })],
];
const ACCEPTED: [string, unknown][] = [
  ["an email alone", minimalContact],
  ["a phone number alone", withBusiness({ phone: "+44 117 496 0123" })],
  ["both", withBusiness({ email: "a@ash.example", phone: "+44 117 496 0123" })],
];

const NEEDS_CONTACT = {
  ok: false,
  errors: { "business.email": FIELD_ERRORS["business.email"]?.required },
};

describe("the business step needs a way to get in touch", () => {
  const draftWith = (business: Record<string, string>) => {
    const draft = answersToDraft(questionnaireAnswersSchema.parse(minimal));
    Object.assign(draft.business, business);
    return draft;
  };

  it("has its own words, which name both ways and say one is enough", () => {
    for (const text of [
      FIELD_ERRORS["business.email"]?.required,
      FIELDS.business.contact.hint,
    ]) {
      expect(text).toMatch(/email address/);
      expect(text).toMatch(/phone number/);
      expect(text).toMatch(/one is enough/i);
    }
  });

  it.each([
    ["nothing", {}],
    ["only spaces", { email: "  ", phone: " " }],
    ["a location alone", { location: "Bristol" }],
  ])("refuses %s, with the message on the email field", (_, business) => {
    const draft = draftWith(business as Record<string, string>);
    expect(validateStep("business", draft)).toEqual(NEEDS_CONTACT);
    expect(draftToAnswers(draft)).toEqual({ ok: false, failing: ["business"] });
  });

  it.each([
    ["an email alone", { email: "hello@ash.example" }],
    ["a phone number alone", { phone: "+44 117 496 0123" }],
  ])("passes with %s", (_, business) => {
    const draft = draftWith(business as Record<string, string>);
    expect(validateStep("business", draft).ok).toBe(true);
    expect(draftToAnswers(draft).ok).toBe(true);
  });

  it("is reported together with the other problems, not after them", () => {
    const result = validateStep("business", emptyDraft());
    expect(!result.ok && Object.keys(result.errors)).toEqual([
      "business.name",
      "business.description",
      "business.email",
    ]);
  });

  it("a mistyped email or phone number is only told it is wrong", () => {
    expect(validateStep("business", draftWith({ email: "nope" }))).toEqual({
      ok: false,
      errors: { "business.email": FIELD_ERRORS["business.email"]?.invalid },
    });
    expect(validateStep("business", draftWith({ phone: "call me" }))).toEqual({
      ok: false,
      errors: { "business.phone": FIELD_ERRORS["business.phone"]?.invalid },
    });
  });
});

describe("the server refuses a submission without one", () => {
  // Any use of the database is recorded: a refusal must come before it.
  const from = vi.fn();
  const actor = {
    db: { from, rpc: from } as never,
    organisationId: ID,
    companyId: ID,
    authorId: ID,
  };
  beforeEach(() => from.mockReset());

  it.each(REFUSED)("refuses %s, at the email field", (_, answers) => {
    const result = submittedAnswersSchema.safeParse(answers);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([
      ["business", "email"],
    ]);
  });

  it.each(ACCEPTED)("accepts %s and changes nothing", (_, answers) => {
    expect(submittedAnswersSchema.parse(answers)).toEqual(
      questionnaireAnswersSchema.parse(answers),
    );
  });

  it.each(["save", "create"] as const)(
    "generation: `%s` with a contact is a valid request, without one it is not",
    async (kind) => {
      for (const [name, answers] of ACCEPTED) {
        expect(
          generationRequestSchema.safeParse({ kind, answers }).success,
          name,
        ).toBe(true);
      }
      for (const [name, answers] of REFUSED) {
        expect(
          await runGeneration({ actor, ai: null }, { kind, answers }),
          name,
        ).toEqual({ ok: false, code: "invalid_request" });
      }
      expect(from).not.toHaveBeenCalled();
    },
  );

  it.each(REFUSED)("a client's answers with %s", async (_, answers) => {
    expect(
      await submitClientAnswers(actor, { companyId: ID, answers }),
    ).toEqual({ ok: false, code: "invalid" });
    expect(from).not.toHaveBeenCalled();
  });

  it.each(REFUSED)("Edit Answers with %s", async (_, answers) => {
    expect(
      await saveAnswersFor(actor, { siteId: ID, baseVersion: 1, answers }),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(from).not.toHaveBeenCalled();
  });
});

describe("answers saved before the rule", () => {
  it.each(REFUSED)("%s: still read from a stored site", (_, answers) => {
    const parsed = questionnaireAnswersSchema.parse(answers);
    expect(readQuestionnaireAnswers(questionnaireSource(parsed))).toEqual(
      parsed,
    );
  });

  it("open in the form as they were saved", () => {
    const draft = answersToDraft(questionnaireAnswersSchema.parse(minimal));
    expect(draft.business).toMatchObject({
      name: "Ash Plumbing",
      email: "",
      phone: "",
    });
  });
});
