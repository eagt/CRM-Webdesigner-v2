import { describe, expect, it } from "vitest";
import {
  applyContent,
  baselineSource,
  carryOverTeamWork,
  generatedContentSchema,
  planContent,
  updateReviews,
  updateSectionFromAnswers,
  writtenRecord,
} from "@/ai";
import {
  siteSpecSchema,
  starterSpec,
  type QuestionnaireAnswers,
  type Review,
  type Section,
  type SiteSpec,
} from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import { bakery, edited } from "./helpers";

/**
 * Edit Answers reaches the reviews section without a whole-site rewrite and
 * without the AI (P3.25a), like the footer links (P3.27). Reviews are put in by
 * code, word for word. `source.written.reviews` records what code last put in,
 * which tells a review the answers made from one the team changed by hand.
 */

const NOW = "2027-01-01T10:00:00.000Z";
const SAM: Review = {
  quote: "The best sourdough in Bristol.\nWorth the queue.",
  name: "Sam Lee",
  role: "Regular customer",
};
const PRIYA: Review = {
  quote: "Our wedding cake was perfect.",
  name: "Priya N.",
};

const withReviews = (reviews: Review[] | undefined) =>
  edited(bakery(), (a) => {
    a.proof = reviews ? { reviews, reviewsAgreed: true } : {};
    if (!reviews) delete a.proof;
  });

/** A site as a whole-site write makes it. */
function written(answers: QuestionnaireAnswers): SiteSpec {
  const plan = planContent(answers);
  const recorded = loadClaudeFixture("site-content-bakery").response
    .toolUses?.[0]?.input as Record<string, Record<string, unknown>>;
  const input: Record<string, unknown> = { seo: recorded.seo };
  for (const slot of plan.slots) input[slot] = { ...recorded[slot] };
  if (plan.slots.includes("testimonials")) {
    input.testimonials = { heading: "What our customers say" };
  }
  const content = generatedContentSchema(plan, answers).parse(input);
  const starter = starterSpec(answers, {
    siteId: "pending",
    now: NOW,
    updatedBy: "user_1",
  });
  return applyContent(starter, answers, { content, plan }).spec;
}

/** The same site after Edit Answers: only the answers differ. */
const withAnswers = (
  spec: SiteSpec,
  answers: QuestionnaireAnswers,
): SiteSpec =>
  spec.source.origin === "questionnaire"
    ? { ...spec, source: { ...spec.source, questionnaireAnswers: answers } }
    : spec;

const all = (spec: SiteSpec) => spec.pages.flatMap((p) => p.sections);
const reviewsSection = (spec: SiteSpec) =>
  all(spec).find((s) => s.type === "testimonials");
const itemsOf = (spec: SiteSpec) => {
  const s = reviewsSection(spec);
  return s?.type === "testimonials" ? s.content.items : undefined;
};
const recordOf = (spec: SiteSpec) =>
  spec.source.origin === "questionnaire" ? spec.source.written : undefined;

/** The team's own edit of a section, by id. */
const editSection = (
  spec: SiteSpec,
  id: string,
  change: (s: Section) => Section,
): SiteSpec => ({
  ...spec,
  pages: spec.pages.map((p) => ({
    ...p,
    sections: p.sections.map((s) => (s.id === id ? change(s) : s)),
  })),
});

describe("the record of what code wrote", () => {
  it("holds the reviews word for word, and no key when there are none", () => {
    expect(writtenRecord(withReviews([SAM, PRIYA])).reviews).toEqual([
      SAM,
      PRIYA,
    ]);
    expect(writtenRecord(withReviews(undefined))).not.toHaveProperty("reviews");
    expect(recordOf(written(withReviews([SAM])))?.reviews).toEqual([SAM]);
    expect(recordOf(written(withReviews(undefined)))).not.toHaveProperty(
      "reviews",
    );
  });

  it("is a valid part of the spec, and a site without it is still valid", () => {
    expect(siteSpecSchema.safeParse(written(withReviews([SAM]))).success).toBe(
      true,
    );
    expect(
      siteSpecSchema.safeParse(written(withReviews(undefined))).success,
    ).toBe(true);
  });

  it("is taken from the previous answers for a site saved before, without changing anything else", () => {
    const site = written(withReviews([SAM]));
    const { written: _w, ...bare } = site.source as Extract<
      SiteSpec["source"],
      { origin: "questionnaire" }
    >;
    void _w;
    const old = { ...site, source: bare } as SiteSpec;
    const next = baselineSource(old.source, withReviews([SAM]));
    expect(next.origin === "questionnaire" && next.written?.reviews).toEqual([
      SAM,
    ]);
  });
});

describe("Edit Answers puts changed reviews in the reviews section", () => {
  it("changes a quote, a name and a role, adds a review, word for word, and nothing else moves", () => {
    const before = written(withReviews([SAM]));
    const sam2 = {
      quote: "Best loaf I have had.\n\nHonestly.",
      name: "Samuel Lee",
    };
    const answers = withReviews([sam2, PRIYA]);
    const result = updateReviews(withAnswers(before, answers), answers);
    expect(result.changed).toBe(true);
    expect(result.kept).toEqual([]);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
    expect(itemsOf(result.spec)).toEqual([
      { quote: sam2.quote, author: "Samuel Lee" },
      { quote: PRIYA.quote, author: "Priya N." },
    ]);
    // Only the reviews section and the record differ.
    const section = (s: SiteSpec) => reviewsSection(s);
    expect(section(result.spec)?.id).toBe(section(before)?.id);
    expect(all(result.spec).map((s) => s.id)).toEqual(
      all(before).map((s) => s.id),
    );
    expect(all(result.spec).filter((s) => s.type !== "testimonials")).toEqual(
      all(before).filter((s) => s.type !== "testimonials"),
    );
    const s = section(result.spec);
    expect(s?.type === "testimonials" && s.content.heading).toBe(
      "What our customers say",
    );
    expect(result.spec.navigation).toEqual(before.navigation);
    expect(result.spec.design).toEqual(before.design);
    expect(recordOf(result.spec)?.reviews).toEqual([sam2, PRIYA]);
  });

  it("keeps a photo or video the team added to a review, by position", () => {
    const site = written(withReviews([SAM, PRIYA]));
    site.mediaLibrary = [
      {
        id: "img_sam",
        kind: "image",
        url: "/media/img_sam.jpg",
        alt: "Sam",
        width: 200,
        height: 200,
      },
    ];
    const before = editSection(site, "sec_home_testimonials", (s) =>
      s.type === "testimonials"
        ? {
            ...s,
            media: ["img_sam"],
            content: {
              ...s.content,
              items: s.content.items.map((item, i) =>
                i === 0 ? { ...item, avatar: "img_sam" } : item,
              ),
            },
          }
        : s,
    );
    const answers = withReviews([{ ...SAM, quote: "Still the best." }, PRIYA]);
    const result = updateReviews(withAnswers(before, answers), answers);
    expect(itemsOf(result.spec)?.[0]).toMatchObject({
      quote: "Still the best.",
      avatar: "img_sam",
    });
    expect(result.kept).toEqual([]);
  });

  it("removes the section when every review is taken out, and the record with it", () => {
    const before = written(withReviews([SAM, PRIYA]));
    const answers = withReviews(undefined);
    const result = updateReviews(withAnswers(before, answers), answers);
    expect(result.changed).toBe(true);
    expect(reviewsSection(result.spec)).toBeUndefined();
    expect(recordOf(result.spec)).not.toHaveProperty("reviews");
    expect(all(result.spec)).toHaveLength(all(before).length - 1);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
  });

  it("adds the section, in the template's place, when reviews are given to a site that had none", () => {
    const before = written(withReviews(undefined));
    const answers = withReviews([SAM]);
    const result = updateReviews(withAnswers(before, answers), answers);
    expect(result.changed).toBe(true);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
    const home = result.spec.pages.find((p) => p.slug === "");
    // Before the FAQ, as in the plan.
    expect(home?.sections.map((s) => s.type)).toEqual([
      "hero",
      "testimonials",
      "faq",
      "cta",
      "footer",
    ]);
    const s = reviewsSection(result.spec);
    expect(s).toMatchObject({
      id: "sec_home_testimonials",
      variant: "grid",
      visible: true,
      anchorId: "testimonials",
    });
    // No heading: code does not write words, and the AI was not called.
    expect(s?.type === "testimonials" && s.content).toEqual({
      items: [{ quote: SAM.quote, author: SAM.name, role: SAM.role }],
    });
    expect(recordOf(result.spec)?.reviews).toEqual([SAM]);
    // The other sections are as they were.
    expect(all(result.spec).filter((x) => x.type !== "testimonials")).toEqual(
      all(before),
    );
  });

  it("reports no change when the section and the record already match, and returns the spec as it was", () => {
    const site = written(withReviews([SAM]));
    const result = updateReviews(site, withReviews([SAM]));
    expect(result.changed).toBe(false);
    expect(result.spec).toBe(site);
    expect(result.kept).toEqual([]);
  });

  it("does nothing to a site that came from a URL", () => {
    const site = written(withReviews([SAM]));
    const url = {
      ...site,
      source: { origin: "url", sourceUrl: "https://old.example/" },
    } as SiteSpec;
    const result = updateReviews(url, withReviews([SAM, PRIYA]));
    expect(result).toEqual({ spec: url, changed: false, kept: [] });
  });
});

describe("what the team did by hand is kept, and said", () => {
  it("does not overwrite a review the team rewrote", () => {
    const made = written(withReviews([SAM, PRIYA]));
    const hand = editSection(made, "sec_home_testimonials", (s) =>
      s.type === "testimonials"
        ? {
            ...s,
            content: {
              ...s.content,
              items: s.content.items.map((item, i) =>
                i === 1 ? { ...item, quote: "Fixed a typo by hand." } : item,
              ),
            },
          }
        : s,
    );
    const answers = withReviews([SAM, { ...PRIYA, quote: "A new quote." }]);
    const result = updateReviews(withAnswers(hand, answers), answers);
    expect(result.kept).toEqual(["changed"]);
    expect(itemsOf(result.spec)).toEqual(itemsOf(hand));
    expect(result.changed).toBe(false);
  });

  it("does not put back a section the team deleted", () => {
    const made = written(withReviews([SAM]));
    const gone: SiteSpec = {
      ...made,
      pages: made.pages.map((p) => ({
        ...p,
        sections: p.sections.filter((s) => s.type !== "testimonials"),
      })),
    };
    const answers = withReviews([SAM, PRIYA]);
    const result = updateReviews(withAnswers(gone, answers), answers);
    expect(result.kept).toEqual(["removed"]);
    expect(reviewsSection(result.spec)).toBeUndefined();
    expect(result.changed).toBe(false);
  });

  it("does not add a second section beside one the team made itself", () => {
    const made = written(withReviews(undefined));
    const own = editSection(
      {
        ...made,
        pages: made.pages.map((p) =>
          p.slug === ""
            ? {
                ...p,
                sections: [
                  p.sections[0]!,
                  {
                    id: "sec_own_1",
                    type: "testimonials",
                    variant: "grid",
                    visible: true,
                    media: [],
                    content: { items: [{ quote: "Mine.", author: "Me" }] },
                  } as Section,
                  ...p.sections.slice(1),
                ],
              }
            : p,
        ),
      },
      "sec_own_1",
      (s) => s,
    );
    const answers = withReviews([SAM]);
    const result = updateReviews(withAnswers(own, answers), answers);
    expect(result.kept).toEqual(["own"]);
    expect(
      all(result.spec).filter((s) => s.type === "testimonials"),
    ).toHaveLength(1);
    expect(result.changed).toBe(false);
  });

  it("removes nothing the team changed when the reviews are taken out", () => {
    const made = written(withReviews([SAM]));
    const hand = editSection(made, "sec_home_testimonials", (s) =>
      s.type === "testimonials"
        ? {
            ...s,
            content: {
              ...s.content,
              items: [{ quote: "Hand made.", author: "Sam" }],
            },
          }
        : s,
    );
    const answers = withReviews(undefined);
    const result = updateReviews(withAnswers(hand, answers), answers);
    expect(result.kept).toEqual(["changed"]);
    expect(reviewsSection(result.spec)).toBeDefined();
  });
});

describe("Write Again on the reviews section", () => {
  it("puts the answers' reviews in with the new heading, and keeps what the team changed", () => {
    const made = written(withReviews([SAM]));
    const answers = withReviews([SAM, PRIYA]);
    const stored = withAnswers(made, answers);
    const rewritten = reviewsSection(stored) as Section;
    const fresh = {
      ...rewritten,
      content: {
        ...(rewritten as Extract<Section, { type: "testimonials" }>).content,
        heading: "Kind words",
      },
    } as Section;
    const update = updateSectionFromAnswers(stored, fresh, answers);
    expect(update.kept).toEqual([]);
    expect(
      update.section.type === "testimonials" && update.section.content,
    ).toMatchObject({
      heading: "Kind words",
      items: [
        { quote: SAM.quote, author: "Sam Lee", role: "Regular customer" },
        { quote: PRIYA.quote, author: "Priya N." },
      ],
    });
    expect(
      update.source.origin === "questionnaire" &&
        update.source.written?.reviews,
    ).toEqual([SAM, PRIYA]);
  });

  it("keeps a review the team changed and reports it", () => {
    const made = written(withReviews([SAM]));
    const hand = editSection(made, "sec_home_testimonials", (s) =>
      s.type === "testimonials"
        ? {
            ...s,
            content: {
              ...s.content,
              items: [{ quote: "By hand.", author: "Sam Lee" }],
            },
          }
        : s,
    );
    const answers = withReviews([SAM, PRIYA]);
    const stored = withAnswers(hand, answers);
    const update = updateSectionFromAnswers(
      stored,
      reviewsSection(stored) as Section,
      answers,
    );
    expect(update.kept).toEqual(["reviews"]);
    expect(update.section).toEqual(reviewsSection(stored));
  });
});

describe("a whole-site rewrite", () => {
  it("records the reviews it wrote, so the section can follow them later", () => {
    const stored = written(withReviews([SAM]));
    const answers = withReviews([SAM, PRIYA]);
    const fresh = written(answers);
    const result = carryOverTeamWork(stored, fresh);
    expect(itemsOf(result.spec)).toHaveLength(2);
    expect(recordOf(result.spec)?.reviews).toEqual([SAM, PRIYA]);
  });
});
