import { describe, expect, it } from "vitest";
import {
  audienceStepSchema,
  mainButtonLink,
  questionnaireAnswersSchema,
  siteSpecSchema,
  starterSpec,
} from "@/spec";
import { submittedAnswersSchema } from "@/crm/questionnaire/contact";
import { bakery, edited, minimal } from "../ai/helpers";
import minimalContact from "../fixtures/questionnaire/minimal-contact.json";

// P3.24: the booking and shop links of the audience step.

const audience = (extra: Record<string, unknown>) => ({
  description: "Neighbours",
  goals: ["book"],
  ...extra,
});

describe("the booking and shop links (P3.24)", () => {
  it("accepts an https address for each of the two goals", () => {
    const result = audienceStepSchema.parse(
      audience({
        goals: ["book", "buy"],
        bookingLink: "https://book.example/visit",
        shopLink: "https://shop.example/",
      }),
    );
    expect(result.bookingLink).toBe("https://book.example/visit");
    expect(result.shopLink).toBe("https://shop.example/");
  });

  it.each([
    ["http", "http://book.example/visit"],
    ["javascript", "javascript:alert(1)"],
    ["data", "data:text/html,hi"],
    ["a mailto address", "mailto:a@b.example"],
    ["no scheme", "book.example/visit"],
    ["text", "not a link"],
    ["a name and password", "https://me:secret@book.example/"],
    ["too long", `https://book.example/${"a".repeat(2100)}`],
  ])("refuses %s", (_name, link) => {
    expect(
      audienceStepSchema.safeParse(audience({ bookingLink: link })).success,
    ).toBe(false);
    expect(
      audienceStepSchema.safeParse(audience({ shopLink: link })).success,
    ).toBe(false);
  });

  it("refuses an empty string (absent is the way to leave it out)", () => {
    expect(
      audienceStepSchema.safeParse(audience({ bookingLink: "" })).success,
    ).toBe(false);
  });

  it("still reads saved answers without the new keys (no version bump)", () => {
    expect(bakery().audience).not.toHaveProperty("bookingLink");
    expect(minimal().audience).not.toHaveProperty("shopLink");
    expect(
      questionnaireAnswersSchema.parse(minimalContact).answersVersion,
    ).toBe(1);
  });

  it("the server's rule refuses a bad link and takes a good one", () => {
    const withLink = (link: string) => ({
      ...bakery(),
      audience: { ...bakery().audience, goals: ["book"], bookingLink: link },
    });
    expect(
      submittedAnswersSchema.safeParse(withLink("http://x.example/")).success,
    ).toBe(false);
    expect(
      submittedAnswersSchema.safeParse(withLink("https://x.example/")).success,
    ).toBe(true);
  });

  it("a site made from answers with a link is a valid spec", () => {
    const answers = edited(bakery(), (a) => {
      a.audience.goals = ["book"];
      a.audience.bookingLink = "https://book.example/visit";
    });
    const spec = starterSpec(answers, {
      siteId: "pending",
      now: "2026-12-31T10:00:00.000Z",
      updatedBy: "user_1",
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });
});

describe("mainButtonLink: only the first goal counts", () => {
  const answersWith = (goals: string[], links: Record<string, string>) =>
    questionnaireAnswersSchema.parse({
      ...bakery(),
      audience: { description: "x", goals, ...links },
    });
  const book = { bookingLink: "https://book.example/" };
  const shop = { shopLink: "https://shop.example/" };

  it("is the booking link when book is first", () => {
    expect(
      mainButtonLink(answersWith(["book", "buy"], { ...book, ...shop })),
    ).toBe("https://book.example/");
  });
  it("is the shop link when buy is first", () => {
    expect(
      mainButtonLink(answersWith(["buy", "book"], { ...book, ...shop })),
    ).toBe("https://shop.example/");
  });
  it("is null when the first goal has no link, whatever the others have", () => {
    expect(mainButtonLink(answersWith(["book", "buy"], shop))).toBeNull();
    expect(mainButtonLink(answersWith(["enquire", "book"], book))).toBeNull();
    expect(mainButtonLink(answersWith(["visit"], book))).toBeNull();
  });
  it("is null for answers saved before the links", () => {
    expect(mainButtonLink(bakery())).toBeNull();
  });
  it("is null when the first goal is neither book nor buy", () => {
    expect(
      mainButtonLink(answersWith(["learn"], { ...book, ...shop })),
    ).toBeNull();
  });
});
