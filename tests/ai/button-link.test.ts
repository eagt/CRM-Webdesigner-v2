import { describe, expect, it } from "vitest";
import {
  applyContent,
  applySectionContent,
  carryOverTeamWork,
  generatedContentSchema,
  planContent,
  promptAnswers,
  userPrompt,
} from "@/ai";
import {
  siteSpecSchema,
  starterSpec,
  type QuestionnaireAnswers,
  type Section,
  type SiteSpec,
} from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import { bakery, edited } from "./helpers";

/**
 * P3.24: the main button (hero and call to action) opens the booking or shop
 * link of the FIRST goal; without one it leads to the contact section.
 */

const NOW = "2026-12-31T10:00:00.000Z";
const BOOK = "https://book.example/visit";
const BOOK2 = "https://book.example/new-place";
const SHOP = "https://shop.example/";

const withGoals = (
  goals: QuestionnaireAnswers["audience"]["goals"],
  links: { bookingLink?: string; shopLink?: string } = {},
  pages: QuestionnaireAnswers["pages"]["wanted"] = [
    "home",
    "about",
    "services",
    "contact",
  ],
) =>
  edited(bakery(), (a) => {
    a.audience = { description: a.audience.description, goals, ...links };
    a.pages.wanted = pages;
  });

function written(answers: QuestionnaireAnswers): SiteSpec {
  const plan = planContent(answers);
  const recorded = loadClaudeFixture("site-content-bakery").response
    .toolUses?.[0]?.input as Record<string, Record<string, unknown>>;
  const input: Record<string, unknown> = { seo: recorded.seo };
  for (const slot of plan.slots) input[slot] = { ...recorded[slot] };
  if (!plan.heroButton)
    delete (input.hero as Record<string, unknown>).buttonLabel;
  const content = generatedContentSchema(plan, answers).parse(input);
  const starter = starterSpec(answers, {
    siteId: "pending",
    now: NOW,
    updatedBy: "user_1",
  });
  return applyContent(starter, answers, { content, plan }).spec;
}

const sectionsOf = (spec: SiteSpec, type: Section["type"]) =>
  spec.pages.flatMap((p) => p.sections).filter((s) => s.type === type);
const target = (spec: SiteSpec, type: "hero" | "cta") => {
  const section = sectionsOf(spec, type)[0];
  if (!section || !("primaryButton" in section.content)) return undefined;
  return section.content.primaryButton?.target;
};
const external = (url: string) => ({ kind: "external", url });

describe("the button target of a written site (P3.24)", () => {
  it("opens the booking link when book is the first goal, on hero and cta", () => {
    const spec = written(withGoals(["book"], { bookingLink: BOOK }));
    expect(target(spec, "hero")).toEqual(external(BOOK));
    expect(target(spec, "cta")).toEqual(external(BOOK));
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it("opens the shop link when buy is the first goal", () => {
    const spec = written(withGoals(["buy"], { shopLink: SHOP }));
    expect(target(spec, "hero")).toEqual(external(SHOP));
    expect(target(spec, "cta")).toEqual(external(SHOP));
  });

  it("leads to the contact page without a link (several pages)", () => {
    const spec = written(withGoals(["book"]));
    expect(target(spec, "hero")).toEqual({
      kind: "page",
      pageId: "page_contact",
    });
    expect(target(spec, "cta")).toEqual({
      kind: "page",
      pageId: "page_contact",
    });
  });

  it("leads to the contact section without a link (one page)", () => {
    const spec = written(withGoals(["book"], {}, ["home"]));
    expect(target(spec, "hero")).toEqual({
      kind: "anchor",
      anchorId: "contact",
    });
  });

  it("opens the link on a one-page site too", () => {
    const spec = written(withGoals(["book"], { bookingLink: BOOK }, ["home"]));
    expect(target(spec, "hero")).toEqual(external(BOOK));
  });

  it("only the first goal counts", () => {
    // Book is second, so its link is not the main button.
    const second = written(
      withGoals(["enquire", "book"], { bookingLink: BOOK }),
    );
    expect(target(second, "hero")).toEqual({
      kind: "page",
      pageId: "page_contact",
    });
    // Buy is first and has no link; the booking link of the second goal is not used.
    const noShop = written(withGoals(["buy", "book"], { bookingLink: BOOK }));
    expect(target(noShop, "hero")).toEqual({
      kind: "page",
      pageId: "page_contact",
    });
    const both = written(
      withGoals(["buy", "book"], { bookingLink: BOOK, shopLink: SHOP }),
    );
    expect(target(both, "hero")).toEqual(external(SHOP));
  });

  it("the plan carries the link, and none for a goal that is not first", () => {
    expect(
      planContent(withGoals(["book"], { bookingLink: BOOK })).buttonLink,
    ).toBe(BOOK);
    expect(
      planContent(withGoals(["visit", "book"], { bookingLink: BOOK }))
        .buttonLink,
    ).toBeNull();
  });
});

describe("the link never goes to the AI (P3.24)", () => {
  const answers = withGoals(["book", "buy"], {
    bookingLink: BOOK,
    shopLink: SHOP,
  });

  it("is not in what the prompt takes from the answers", () => {
    const sent = promptAnswers(answers);
    expect(sent.audience).not.toHaveProperty("bookingLink");
    expect(sent.audience).not.toHaveProperty("shopLink");
    expect(sent.audience.goals).toEqual(["book", "buy"]);
    expect(JSON.stringify(sent)).not.toContain("book.example");
  });

  it("is not in the user prompt", () => {
    const prompt = userPrompt(planContent(answers), answers);
    expect(prompt).not.toContain("book.example");
    expect(prompt).not.toContain("shop.example");
  });
});

describe("rewriting one section keeps the button target (P3.24)", () => {
  it("keeps the stored target when the hero text is rewritten", () => {
    const spec = written(withGoals(["book"], { bookingLink: BOOK }));
    const hero = sectionsOf(spec, "hero")[0]!;
    const rewritten = applySectionContent(hero, {
      hero: { heading: "New", subheading: "New again", buttonLabel: "Reserve" },
    });
    if (rewritten.type !== "hero") throw new Error("not a hero");
    expect(rewritten.content.primaryButton).toEqual({
      label: "Reserve",
      target: external(BOOK),
    });
  });
});

/** The site as saved after Edit Answers: new answers, the rest as stored. */
const afterEdit = (
  stored: SiteSpec,
  answers: QuestionnaireAnswers,
): SiteSpec => ({
  ...stored,
  source: {
    ...stored.source,
    questionnaireAnswers: answers,
  } as SiteSpec["source"],
});

/** A whole-site rewrite of `stored` for `answers`. */
const rewrite = (stored: SiteSpec, answers: QuestionnaireAnswers) =>
  carryOverTeamWork(afterEdit(stored, answers), written(answers)).spec;

/** The site as the first whole-site write leaves it. */
const firstWrite = (answers: QuestionnaireAnswers) =>
  carryOverTeamWork(written(answers), written(answers)).spec;

const setTarget = (spec: SiteSpec, type: "hero" | "cta", to: unknown) => {
  const copy = structuredClone(spec);
  const section = sectionsOf(copy, type)[0]!;
  (
    section.content as { primaryButton: { target: unknown } }
  ).primaryButton.target = to;
  return copy;
};
const contactPage = { kind: "page", pageId: "page_contact" };

describe("a whole-site rewrite and the link (P3.24)", () => {
  it("a link added in Edit Answers reaches both buttons", () => {
    const stored = firstWrite(withGoals(["book"]));
    expect(target(stored, "hero")).toEqual(contactPage);
    const next = rewrite(stored, withGoals(["book"], { bookingLink: BOOK }));
    expect(target(next, "hero")).toEqual(external(BOOK));
    expect(target(next, "cta")).toEqual(external(BOOK));
  });

  it("a link changed in Edit Answers reaches both buttons", () => {
    const stored = firstWrite(withGoals(["book"], { bookingLink: BOOK }));
    expect(target(stored, "hero")).toEqual(external(BOOK));
    const next = rewrite(stored, withGoals(["book"], { bookingLink: BOOK2 }));
    expect(target(next, "hero")).toEqual(external(BOOK2));
    expect(target(next, "cta")).toEqual(external(BOOK2));
  });

  it("a link removed leads both buttons back to the contact section", () => {
    const stored = firstWrite(withGoals(["book"], { bookingLink: BOOK }));
    const next = rewrite(stored, withGoals(["book"]));
    expect(target(next, "hero")).toEqual(contactPage);
    expect(target(next, "cta")).toEqual(contactPage);
  });

  it("a goal moved from first leads both buttons back to the contact section", () => {
    const stored = firstWrite(withGoals(["book"], { bookingLink: BOOK }));
    const next = rewrite(
      stored,
      withGoals(["enquire", "book"], { bookingLink: BOOK }),
    );
    expect(target(next, "hero")).toEqual(contactPage);
    expect(target(next, "cta")).toEqual(contactPage);
  });

  it("a changed goal moves the buttons from the booking to the shop link", () => {
    const stored = firstWrite(withGoals(["book"], { bookingLink: BOOK }));
    const next = rewrite(
      stored,
      withGoals(["buy"], { shopLink: SHOP, bookingLink: BOOK }),
    );
    expect(target(next, "hero")).toEqual(external(SHOP));
  });

  it("keeps the labels the AI just wrote", () => {
    const stored = firstWrite(withGoals(["book"]));
    const answers = withGoals(["book"], { bookingLink: BOOK });
    const fresh = written(answers);
    const next = carryOverTeamWork(afterEdit(stored, answers), fresh).spec;
    const label = (spec: SiteSpec) => {
      const hero = sectionsOf(spec, "hero")[0]!;
      return hero.type === "hero" ? hero.content.primaryButton?.label : "";
    };
    expect(label(next)).toBe(label(fresh));
  });

  it("a target the team set by hand is kept, with a link added, changed or removed", () => {
    const hand = external("https://team.example/menu");
    for (const type of ["hero", "cta"] as const) {
      const base = setTarget(firstWrite(withGoals(["book"])), type, hand);
      const added = rewrite(base, withGoals(["book"], { bookingLink: BOOK }));
      expect(target(added, type)).toEqual(hand);
      // The other button was generated: it follows the link.
      const other = type === "hero" ? "cta" : "hero";
      expect(target(added, other)).toEqual(external(BOOK));

      const stored = setTarget(
        firstWrite(withGoals(["book"], { bookingLink: BOOK })),
        type,
        hand,
      );
      expect(
        target(
          rewrite(stored, withGoals(["book"], { bookingLink: BOOK2 })),
          type,
        ),
      ).toEqual(hand);
      expect(target(rewrite(stored, withGoals(["book"])), type)).toEqual(hand);
    }
  });

  it("a target the team pointed at another page is kept", () => {
    const hand = { kind: "page", pageId: "page_services" };
    const stored = setTarget(firstWrite(withGoals(["book"])), "hero", hand);
    const next = rewrite(stored, withGoals(["book"], { bookingLink: BOOK }));
    expect(target(next, "hero")).toEqual(hand);
  });

  it("records the link the buttons were written from, and drops it when removed", () => {
    const stored = firstWrite(withGoals(["book"], { bookingLink: BOOK }));
    expect(stored.source).toMatchObject({ buttonLink: BOOK });
    const removed = rewrite(stored, withGoals(["book"]));
    expect(removed.source).not.toHaveProperty("buttonLink");
    expect(siteSpecSchema.safeParse(removed).success).toBe(true);
  });

  it("a site saved before the links (no record) keeps what it has, and takes a new link", () => {
    const stored = written(withGoals(["book"]));
    expect(stored.source).not.toHaveProperty("buttonLink");
    const next = rewrite(stored, withGoals(["book"], { bookingLink: BOOK }));
    expect(target(next, "hero")).toEqual(external(BOOK));
  });

  it("works on one page, where the contact target is an anchor", () => {
    const home = ["home"] as const;
    const stored = firstWrite(withGoals(["book"], {}, [...home]));
    expect(target(stored, "hero")).toEqual({
      kind: "anchor",
      anchorId: "contact",
    });
    const added = rewrite(
      stored,
      withGoals(["book"], { bookingLink: BOOK }, [...home]),
    );
    expect(target(added, "hero")).toEqual(external(BOOK));
    const removed = rewrite(added, withGoals(["book"], {}, [...home]));
    expect(target(removed, "hero")).toEqual({
      kind: "anchor",
      anchorId: "contact",
    });
  });
});
