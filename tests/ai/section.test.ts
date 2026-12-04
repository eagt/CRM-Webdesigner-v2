import { describe, expect, it } from "vitest";
import {
  applyContent,
  applySectionContent,
  generateContent,
  generatedContentSchema,
  generateSectionContent,
  planContent,
  planSection,
  slotOf,
  SLOTS,
  userPrompt,
  contentTool,
} from "@/ai";
import {
  DEFAULT_TEMPLATE,
  sectionSchema,
  siteSpecSchema,
  starterSpec,
  type Section,
  type SiteSpec,
} from "@/spec";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import { deepFreeze } from "../spec/helpers";
import { bakery, noSleep } from "./helpers";

// P3.6: rewriting ONE section: a one-slot plan, one small call, and a merge
// that replaces only the text. Mock client only; no AI call is ever made.

const NOW = "2026-11-27T10:00:00.000Z";

/** The bakery site as the whole-site step builds it. */
function bakerySite(): SiteSpec {
  const answers = bakery();
  const plan = planContent(answers);
  const content = generatedContentSchema(plan, answers).parse(
    loadClaudeFixture("site-content-bakery").response.toolUses?.[0]?.input,
  );
  const starter = starterSpec(answers, {
    siteId: "site_1",
    now: NOW,
    updatedBy: "user_1",
  });
  return applyContent(starter, answers, { content, plan }).spec;
}

const sectionOf = (spec: SiteSpec, id: string): Section => {
  const found = spec.pages
    .flatMap((page) => page.sections)
    .find((section) => section.id === id);
  if (!found) throw new Error(`No section ${id}`);
  return found;
};

const contentOf = (fixture: string) =>
  loadClaudeFixture(fixture).response.toolUses?.[0]?.input as Record<
    string,
    never
  >;

describe("planSection", () => {
  it("is one slot, no pages, no SEO text and no warnings", () => {
    for (const slot of SLOTS) {
      const plan = planSection(slot);
      expect(plan.slots).toEqual([slot]);
      expect(plan.pages).toEqual([]);
      expect(plan.writeSeo).toBe(false);
      expect(plan.warnings).toEqual([]);
      expect(plan.template).toBe(DEFAULT_TEMPLATE);
    }
  });

  it("asks for a hero button label only when the stored hero has a button", () => {
    expect(planSection("hero", { heroButton: true }).heroButton).not.toBeNull();
    expect(planSection("hero", { heroButton: false }).heroButton).toBeNull();
    expect(planSection("hero").heroButton).toBeNull();
    expect(planSection("about", { heroButton: true }).heroButton).toBeNull();
  });

  it("leaves the whole-site plan as it was: SEO text is still asked for", () => {
    expect(planContent(bakery()).writeSeo).toBe(true);
  });
});

describe("the answer for one section", () => {
  it("has exactly that slot as its key, and no seo", () => {
    const answers = bakery();
    const schema = generatedContentSchema(planSection("about"), answers);
    expect(Object.keys(schema.shape)).toEqual(["about"]);
    expect(schema.safeParse(contentOf("section-about")).success).toBe(true);
    // Another section's text, or the SEO text, is not part of this answer.
    expect(
      schema.safeParse({
        ...contentOf("section-about"),
        seo: { description: "x" },
      }).success,
    ).toBe(false);
    expect(schema.safeParse(contentOf("section-hero")).success).toBe(false);
  });

  it("asks the model for that section only, with no SEO line", () => {
    const answers = bakery();
    const plan = planSection("services");
    const prompt = userPrompt(plan, answers);
    expect(prompt).toContain("services:");
    expect(prompt).not.toContain("hero:");
    expect(prompt).not.toContain("about:");
    expect(prompt).not.toContain("seo.description");
    const tool = contentTool(plan, answers);
    expect(Object.keys(tool.input_schema.properties as object)).toEqual([
      "services",
    ]);
  });
});

describe("generateSectionContent", () => {
  it("makes one call and returns the text and the tokens used", async () => {
    const claude = createMockClaude([loadClaudeFixture("section-about")]);
    const result = await generateSectionContent({
      client: claude,
      answers: bakery(),
      slot: "about",
      sleep: noSleep,
    });
    expect(result.content.about?.heading).toBe("Baked by one family");
    expect(result.content.seo).toBeUndefined();
    expect(result.usage).toEqual({
      inputTokens: 310,
      outputTokens: 64,
      calls: 1,
    });
    expect(claude.calls).toHaveLength(1);
    expect(claude.remaining()).toBe(0);
  });

  it("is cheaper to ask than the whole site: the request is shorter", async () => {
    const one = createMockClaude([loadClaudeFixture("section-hero")]);
    const all = createMockClaude([loadClaudeFixture("site-content-bakery")]);
    await generateSectionContent({
      client: one,
      answers: bakery(),
      slot: "hero",
      heroButton: true,
      sleep: noSleep,
    });
    await generateContent({ client: all, answers: bakery(), sleep: noSleep });
    const size = (c: typeof one) => JSON.stringify(c.calls[0]).length;
    expect(size(one)).toBeLessThan(size(all));
  });

  it("repairs an answer that is for the wrong section, like any invalid answer", async () => {
    const claude = createMockClaude([
      loadClaudeFixture("section-hero"),
      loadClaudeFixture("section-about"),
    ]);
    const result = await generateSectionContent({
      client: claude,
      answers: bakery(),
      slot: "about",
      sleep: noSleep,
    });
    expect(result.attempts).toBe(2);
    expect(result.content.about).toBeDefined();
  });
});

describe("applySectionContent", () => {
  it("replaces only the text of an about section: id, variant, media, visibility and anchor stay", () => {
    const spec = bakerySite();
    const about = sectionOf(spec, "sec_about_about");
    // As an editor would leave it: hidden, with a picture, another variant.
    const stored = sectionSchema.parse({
      ...about,
      variant: "text",
      visible: false,
      media: ["media_a"],
      content: {
        ...(about.type === "about" ? about.content : {}),
        visual: "media_a",
      },
    });
    deepFreeze(stored);
    const next = applySectionContent(stored, contentOf("section-about"));
    expect(next).toMatchObject({
      id: stored.id,
      type: "about",
      variant: stored.variant,
      visible: false,
      media: ["media_a"],
      anchorId: stored.anchorId,
    });
    expect(next.type === "about" && next.content).toEqual({
      heading: "Baked by one family",
      body: expect.stringContaining("Fennel & Flour"),
      visual: "media_a",
    });
    expect(Object.keys(next)).toEqual(Object.keys(stored));
  });

  it("keeps the hero's button target and gives it the new label; adds no button when there was none", () => {
    const spec = bakerySite();
    const hero = sectionOf(spec, "sec_home_hero");
    const withButton = applySectionContent(hero, contentOf("section-hero"));
    expect(
      withButton.type === "hero" && withButton.content.primaryButton,
    ).toEqual({
      label: "Come and say hello",
      target: { kind: "page", pageId: "page_contact" },
    });
    expect(withButton.type === "hero" && withButton.content.heading).toBe(
      "Every loaf starts before sunrise",
    );

    const bare = sectionSchema.parse({
      ...hero,
      content: { heading: "Old", subheading: "Old too" },
    });
    const noButton = applySectionContent(
      bare,
      contentOf("section-hero-no-button"),
    );
    expect(noButton.type === "hero" && noButton.content).toEqual({
      heading: "Every loaf starts before sunrise",
      subheading: expect.any(String),
    });
    // A label the model sent for a hero with no button is not turned into one.
    const surplus = applySectionContent(bare, contentOf("section-hero"));
    expect(surplus.type === "hero" && "primaryButton" in surplus.content).toBe(
      false,
    );
  });

  it("keeps a service's image and button when the same service is written again", () => {
    const spec = bakerySite();
    const services = sectionOf(spec, "sec_services_services");
    if (services.type !== "services") throw new Error("expected services");
    const stored = sectionSchema.parse({
      ...services,
      media: ["media_a"],
      content: {
        ...services.content,
        items: services.content.items.map((item, i) =>
          i === 1 ? { ...item, image: "media_a" } : item,
        ),
      },
    });
    const next = applySectionContent(stored, contentOf("section-services"));
    if (next.type !== "services") throw new Error("expected services");
    expect(next.content.items.map((i) => i.title)).toEqual([
      "Daily bread",
      "Celebration cakes",
      "Wholesale",
    ]);
    expect(next.content.items[1]?.image).toBe("media_a");
    expect(next.content.items[0]?.image).toBeUndefined();
    expect(next.media).toEqual(["media_a"]);
  });

  it("keeps the contact details, which come from the answers and not from the AI", () => {
    const spec = bakerySite();
    const contact = sectionOf(spec, "sec_contact_contact");
    const next = applySectionContent(contact, contentOf("section-contact"));
    expect(next.type === "contact" && next.content).toEqual({
      heading: "Drop in or get in touch",
      intro: "Ask about an order, or come and see us.",
      email: "hello@fennelandflour.example",
      phone: "+44 117 496 0123",
      address: "Bristol",
    });
  });

  it("does not change the section it was given, and the result is a valid spec section", () => {
    const spec = bakerySite();
    const about = deepFreeze(
      structuredClone(sectionOf(spec, "sec_about_about")),
    );
    expect(() =>
      applySectionContent(about, contentOf("section-about")),
    ).not.toThrow();
    const rebuilt: SiteSpec = {
      ...spec,
      pages: spec.pages.map((page) => ({
        ...page,
        sections: page.sections.map((s) =>
          s.id === about.id
            ? applySectionContent(about, contentOf("section-about"))
            : s,
        ),
      })),
    };
    expect(siteSpecSchema.safeParse(rebuilt).success).toBe(true);
  });

  it("refuses a section the AI does not write, and text for another section", () => {
    const spec = bakerySite();
    const footer = sectionOf(spec, "sec_home_footer");
    expect(slotOf(footer)).toBeUndefined();
    expect(() =>
      applySectionContent(footer, contentOf("section-about")),
    ).toThrow(RangeError);
    const about = sectionOf(spec, "sec_about_about");
    expect(() => applySectionContent(about, contentOf("section-hero"))).toThrow(
      RangeError,
    );
  });

  it("names the slot of each section the AI writes", () => {
    const spec = bakerySite();
    const slots = spec.pages
      .flatMap((page) => page.sections)
      .map((section) => slotOf(section));
    expect(slots.filter(Boolean).sort()).toEqual([
      "about",
      "contact",
      "cta",
      "faq",
      "hero",
      "services",
    ]);
  });
});
