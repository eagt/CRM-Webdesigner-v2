import { describe, expect, it } from "vitest";
import {
  applyContent,
  applySectionContent,
  buildRequest,
  generateContent,
  generatedContentSchema,
  generateSectionContent,
  planContent,
  planSection,
  promptAnswers,
  slotOf,
  SLOTS,
  SYSTEM_PROMPT,
  userPrompt,
} from "@/ai";
import {
  questionnaireAnswersSchema,
  siteSpecSchema,
  starterSpec,
  type QuestionnaireAnswers,
  type Section,
} from "@/spec";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import proofJson from "../fixtures/questionnaire/proof.json";
import { bakery, edited, noSleep } from "./helpers";

// P3.25a: "Proof and Photos". The difference, qualifications and years are
// facts the AI may use. Reviews are put in by code, word for word, and are
// never sent to the AI. No reviews: no section.

const withProof = (): QuestionnaireAnswers =>
  questionnaireAnswersSchema.parse(structuredClone(proofJson));

/** The bakery with the proof of the fixture: two reviews. */
const withReviews = () =>
  edited(bakery(), (a) => {
    a.proof = structuredClone(withProof().proof);
  });

const REVIEWS = withProof().proof!.reviews!;
const secrets = [
  ...REVIEWS.flatMap((r) => [r.quote, r.name, ...(r.role ? [r.role] : [])]),
  "Worth the queue.",
];

const recorded = () =>
  loadClaudeFixture("site-content-bakery").response.toolUses?.[0]
    ?.input as Record<string, unknown>;

/** The recorded answer, with the heading the AI writes for the reviews. */
const writtenFor = (answers: QuestionnaireAnswers) => {
  const plan = planContent(answers);
  const input = {
    ...Object.fromEntries(
      ["seo", ...plan.slots].map((slot) => [slot, recorded()[slot]]),
    ),
    ...(plan.slots.includes("testimonials")
      ? { testimonials: { heading: "What our customers say" } }
      : {}),
  };
  return { plan, input };
};

function build(answers: QuestionnaireAnswers) {
  const { plan, input } = writtenFor(answers);
  const content = generatedContentSchema(plan, answers).parse(input);
  const starter = starterSpec(answers, {
    siteId: "pending",
    now: "2027-01-01T10:00:00.000Z",
    updatedBy: "user_1",
  });
  return applyContent(starter, answers, { plan, content });
}

const sectionsOf = (spec: ReturnType<typeof build>["spec"]) =>
  spec.pages.flatMap((p) => p.sections);

describe("the plan with and without each part of the proof", () => {
  it("has no reviews section without reviews, whatever else the proof holds", () => {
    expect(planContent(bakery()).slots).not.toContain("testimonials");
    const facts = edited(bakery(), (a) => {
      a.proof = {
        difference: "We mill our own flour.",
        qualifications: "Level 3 diploma in baking",
        yearsTrading: 12,
      };
    });
    const plan = planContent(facts);
    expect(plan.slots).not.toContain("testimonials");
    expect(plan.pages.flatMap((p) => p.slots)).not.toContain("testimonials");
    expect(sectionsOf(build(facts).spec).map((s) => s.type)).not.toContain(
      "testimonials",
    );
  });

  it("has the reviews section on home, in the template's order, when there are reviews", () => {
    const plan = planContent(withReviews());
    expect(plan.slots).toContain("testimonials");
    const home = plan.pages.find((p) => p.slug === "");
    expect(home?.slots).toEqual(["hero", "testimonials", "faq", "cta"]);
    // Not on the other pages.
    for (const page of plan.pages.filter((p) => p.slug !== "")) {
      expect(page.slots).not.toContain("testimonials");
    }
  });

  it("puts the reviews on a one-page site too", () => {
    const one = edited(withReviews(), (a) => {
      a.pages.wanted = ["home"];
    });
    const home = planContent(one).pages.find((p) => p.slug === "");
    expect(home?.slots).toContain("testimonials");
  });

  it("each part of the proof alone still gives a valid plan", () => {
    for (const proof of [
      { difference: "We mill our own flour." },
      { qualifications: "Level 3" },
      { yearsTrading: 3 },
    ]) {
      const a = edited(bakery(), (x) => {
        x.proof = proof;
      });
      expect(siteSpecSchema.safeParse(build(a).spec).success).toBe(true);
    }
  });

  it("leaves the plan of answers saved without the step unchanged", () => {
    const plain = planContent(bakery());
    const emptyProof = planContent(edited(bakery(), (a) => (a.proof = {})));
    expect(emptyProof).toEqual(plain);
  });
});

describe("the AI writes the reviews' heading only", () => {
  it("asks for a heading and refuses anything else under testimonials", () => {
    const answers = withReviews();
    const plan = planContent(answers);
    const schema = generatedContentSchema(plan, answers);
    const good = { ...writtenFor(answers).input };
    expect(schema.safeParse(good).success).toBe(true);
    for (const extra of [
      {
        heading: "Kind words",
        items: [{ quote: "Made up", author: "Nobody" }],
      },
      { heading: "Kind words", quotes: ["x"] },
    ]) {
      expect(schema.safeParse({ ...good, testimonials: extra }).success).toBe(
        false,
      );
    }
    expect(
      schema.safeParse({ ...good, testimonials: { heading: "" } }).success,
    ).toBe(false);
  });

  it("does not ask for the reviews' heading when there are no reviews", () => {
    const plan = planContent(bakery());
    expect(
      generatedContentSchema(plan, bakery()).safeParse({
        ...writtenFor(bakery()).input,
        testimonials: { heading: "Kind words" },
      }).success,
    ).toBe(false);
  });
});

describe("reviews reach the spec unchanged", () => {
  it("writes each quote, name and role word for word, in order", () => {
    const { spec } = build(withReviews());
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
    const section = sectionsOf(spec).find((s) => s.type === "testimonials");
    expect(section?.id).toBe("sec_home_testimonials");
    expect(section?.type === "testimonials" && section.content).toEqual({
      heading: "What our customers say",
      items: [
        {
          quote: "The best sourdough in Bristol.\nWorth the queue.",
          author: "Sam Lee",
          role: "Regular customer",
        },
        { quote: "Our wedding cake was perfect.", author: "Priya N." },
      ],
    });
    expect(section?.variant).toBe("grid");
    expect(section?.visible).toBe(true);
  });

  it("keeps characters a rewrite might change: quotes, emoji, other scripts, markup-like text", () => {
    const odd = "“Très bon” — 10/10 😀 <b>wow</b> & more…  two  spaces";
    const a = edited(bakery(), (x) => {
      x.proof = {
        reviews: [{ quote: odd, name: "Zoë Łukasz" }],
        reviewsAgreed: true,
      };
    });
    const { spec } = build(a);
    const section = sectionsOf(spec).find((s) => s.type === "testimonials");
    expect(section?.type === "testimonials" && section.content.items).toEqual([
      { quote: odd, author: "Zoë Łukasz" },
    ]);
  });

  it("puts nothing from the AI in the items, whatever the heading says", () => {
    const { spec } = build(withReviews());
    const section = sectionsOf(spec).find((s) => s.type === "testimonials");
    const items = section?.type === "testimonials" ? section.content.items : [];
    expect(items.map((i) => i.quote)).toEqual(REVIEWS.map((r) => r.quote));
    expect(items.map((i) => i.author)).toEqual(REVIEWS.map((r) => r.name));
  });

  it("has no reviews section without reviews", () => {
    const { spec } = build(bakery());
    expect(sectionsOf(spec).map((s) => s.type)).not.toContain("testimonials");
  });

  it("the reviews are recorded in the answers of the stored site, for Edit Answers", () => {
    const { spec } = build(withReviews());
    expect(spec.source.origin).toBe("questionnaire");
    expect(
      spec.source.origin === "questionnaire" &&
        (
          spec.source.questionnaireAnswers as {
            proof?: { reviews?: unknown[] };
          }
        ).proof?.reviews,
    ).toHaveLength(2);
  });
});

describe("the AI request never holds a review (privacy)", () => {
  const answers = withReviews();
  const blob = (value: unknown) => JSON.stringify(value);

  it("promptAnswers sends the facts and never a review, a name, a role or the confirmation", () => {
    const sent = promptAnswers(answers) as Record<string, unknown>;
    expect(sent.proof).toEqual({
      difference: "We mill our own flour every week.",
      qualifications: "Level 3 diploma in baking",
      yearsTrading: 12,
    });
    const text = blob(sent);
    for (const secret of secrets) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/reviews|reviewsAgreed|Sam Lee|Priya/i);
  });

  it("sends no proof at all when none was given", () => {
    expect(promptAnswers(bakery())).not.toHaveProperty("proof");
    const reviewsOnly = edited(bakery(), (a) => {
      a.proof = { reviews: [REVIEWS[0]!], reviewsAgreed: true };
    });
    expect(promptAnswers(reviewsOnly)).not.toHaveProperty("proof");
  });

  it("the whole request (system, prompt and tool) holds no review", () => {
    const plan = planContent(answers);
    const request = buildRequest(plan, answers, {
      model: "m",
      maxTokens: 1000,
    });
    const text = blob(request);
    for (const secret of secrets) expect(text).not.toContain(secret);
    expect(userPrompt(plan, answers)).toContain(
      "We mill our own flour every week.",
    );
    expect(text).toContain("testimonials");
  });

  it("the request a mock client receives holds no review, for the whole site and for one section", async () => {
    const { plan, input } = writtenFor(answers);
    const client = createMockClaude([
      {
        name: "whole",
        response: { toolUses: [{ name: "write_site_content", input }] },
      },
      {
        name: "one",
        response: {
          toolUses: [
            {
              name: "write_site_content",
              input: { testimonials: { heading: "Kind words" } },
            },
          ],
        },
      },
    ]);
    await generateContent({ client, answers, plan, sleep: noSleep });
    await generateSectionContent({
      client,
      answers,
      slot: "testimonials",
      sleep: noSleep,
    });
    expect(client.calls).toHaveLength(2);
    for (const call of client.calls) {
      for (const secret of secrets) expect(blob(call)).not.toContain(secret);
    }
  });

  it("tells the model to use only the given facts and to write no review", () => {
    expect(SYSTEM_PROMPT).toMatch(/proof/i);
    expect(SYSTEM_PROMPT).toMatch(/never invent/i);
    const plan = planContent(answers);
    expect(userPrompt(plan, answers)).toMatch(
      /testimonials:.*Do not write any review, quote or name/i,
    );
  });
});

describe("Write Again on the reviews section", () => {
  it("is a section the AI can write, and it changes the heading only", () => {
    expect(SLOTS).toContain("testimonials");
    const { spec } = build(withReviews());
    const stored = sectionsOf(spec).find(
      (s) => s.type === "testimonials",
    ) as Section;
    expect(slotOf(stored)).toBe("testimonials");
    const next = applySectionContent(stored, {
      testimonials: { heading: "Kind words" },
    });
    expect(next.type === "testimonials" && next.content.heading).toBe(
      "Kind words",
    );
    expect(next.type === "testimonials" && next.content.items).toEqual(
      stored.type === "testimonials" ? stored.content.items : [],
    );
    expect(planSection("testimonials").slots).toEqual(["testimonials"]);
  });
});
