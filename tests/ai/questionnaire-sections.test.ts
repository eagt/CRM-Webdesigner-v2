import { describe, expect, it } from "vitest";
import {
  applyContent,
  applySectionContent,
  contentTool,
  FAQ_ITEMS,
  generatedContentSchema,
  planContent,
  planSection,
  slotOf,
  SLOTS,
  SYSTEM_PROMPT,
  TEXT_LIMITS,
  userPrompt,
} from "@/ai";
import { sectionLabel } from "@/crm/generation/strings";
import { renderSiteHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import {
  DEFAULT_TEMPLATE,
  sectionSchema,
  siteSpecSchema,
  starterSpec,
  type QuestionnaireAnswers,
  type Section,
  type SiteSpec,
} from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import { bakery, edited, minimal } from "./helpers";

// P8.6a: the questionnaire path writes an FAQ and a call to action (CTA), the
// new section types it can fill honestly from the answers. Mock data only.

const NOW = "2026-12-04T10:00:00.000Z";
const input = (name: string) =>
  loadClaudeFixture(name).response.toolUses?.[0]?.input as Record<
    string,
    unknown
  >;
const onePage = () =>
  edited(bakery(), (a) => {
    a.pages.wanted = ["home"];
  });

function build(answers: QuestionnaireAnswers, fixture = "site-content-bakery") {
  const plan = planContent(answers);
  const content = generatedContentSchema(plan, answers).parse(input(fixture));
  const starter = starterSpec(answers, {
    siteId: "site_1",
    now: NOW,
    updatedBy: "user_1",
  });
  return { plan, ...applyContent(starter, answers, { content, plan }) };
}

const sectionOf = (spec: SiteSpec, id: string): Section => {
  const found = spec.pages
    .flatMap((page) => page.sections)
    .find((section) => section.id === id);
  if (!found) throw new Error(`No section ${id}`);
  return found;
};

describe("the plan offers the FAQ and the CTA", () => {
  it("are slots the AI writes, in the template's home order", () => {
    expect(SLOTS).toContain("faq");
    expect(SLOTS).toContain("cta");
    const home = DEFAULT_TEMPLATE.sectionOrder.home;
    // With the URL path's types between them (P8.6b). The reviews' heading
    // (P3.25a) is a slot too, planned only when reviews were given.
    expect(
      home.filter((type) => (SLOTS as readonly string[]).includes(type)),
    ).toEqual([
      "hero",
      "services",
      "about",
      "testimonials",
      "faq",
      "cta",
      "contact",
    ]);
    expect(DEFAULT_TEMPLATE.variants.faq).toBe("accordion");
    expect(DEFAULT_TEMPLATE.variants.cta).toBe("banner");
  });

  it("puts the FAQ and a CTA to the contact page on home when contact has its own page", () => {
    const plan = planContent(bakery());
    expect(plan.pages[0]).toEqual({
      pageId: "page_home",
      slug: "",
      slots: ["hero", "faq", "cta"],
    });
    expect(plan.slots).toEqual([
      "hero",
      "faq",
      "cta",
      "about",
      "services",
      "contact",
    ]);
  });

  it("has no CTA on a one-page site: the contact section follows right after", () => {
    const plan = planContent(onePage());
    expect(plan.pages).toEqual([
      {
        pageId: "page_home",
        slug: "",
        slots: ["hero", "services", "about", "faq", "contact"],
      },
    ]);
  });

  it("has no CTA when there is no contact section to point at, and still an FAQ", () => {
    const plan = planContent(minimal());
    expect(plan.slots).toEqual(["hero", "services", "about", "faq"]);
  });
});

describe("the answer for the FAQ and the CTA", () => {
  const plan = planContent(bakery());
  const schema = generatedContentSchema(plan, bakery());
  const valid = () => structuredClone(input("site-content-bakery"));

  it("accepts the recorded answers for both questionnaires", () => {
    expect(schema.safeParse(valid()).success).toBe(true);
    const small = planContent(minimal());
    expect(
      generatedContentSchema(small, minimal()).safeParse(
        input("site-content-minimal"),
      ).success,
    ).toBe(true);
  });

  it("is plain text within limits, strict, and has between the least and most FAQ items", () => {
    const answer = valid() as {
      faq: { heading: string; items: { question: string; answer: string }[] };
      cta: Record<string, string>;
    };
    const item = answer.faq.items[0]!;
    const cases: [string, (a: typeof answer) => void][] = [
      ["html in an answer", (a) => (a.faq.items[0]!.answer = "<b>Yes</b>")],
      [
        "too long a question",
        (a) =>
          (a.faq.items[0]!.question = "q".repeat(TEXT_LIMITS.question + 1)),
      ],
      [
        "too long an answer",
        (a) => (a.faq.items[0]!.answer = "a".repeat(TEXT_LIMITS.answer + 1)),
      ],
      [
        "too few items",
        (a) => (a.faq.items = a.faq.items.slice(0, FAQ_ITEMS.min - 1)),
      ],
      [
        "too many items",
        (a) =>
          (a.faq.items = Array.from({ length: FAQ_ITEMS.max + 1 }, () => item)),
      ],
      [
        "an extra key in an item",
        (a) => ((a.faq.items[0] as never as Record<string, string>).link = "x"),
      ],
      ["no CTA button label", (a) => delete a.cta.buttonLabel],
      ["a CTA target", (a) => (a.cta.target = "/contact")],
      ["a blank CTA body", (a) => (a.cta.body = "   ")],
    ];
    for (const [name, edit] of cases) {
      const copy = structuredClone(answer);
      edit(copy);
      expect(schema.safeParse(copy).success, name).toBe(false);
    }
  });

  it("does not ask for a CTA when the plan has none", () => {
    const single = generatedContentSchema(planContent(onePage()), onePage());
    expect(Object.keys(single.shape)).not.toContain("cta");
    expect(Object.keys(single.shape)).toContain("faq");
  });
});

describe("the prompt and the tool", () => {
  it("tell the model what the FAQ and the CTA are, and that answers use only the questionnaire", () => {
    const prompt = userPrompt(planContent(bakery()), bakery());
    expect(prompt).toMatch(/^- faq: /m);
    expect(prompt).toMatch(/^- cta: /m);
    expect(prompt).toContain(`${FAQ_ITEMS.min} to ${FAQ_ITEMS.max}`);
    expect(prompt).toMatch(/answer only from the questionnaire/i);
    expect(SYSTEM_PROMPT).toMatch(/never invent facts/i);
  });

  it("offer the FAQ and CTA in the tool's input schema exactly when planned", () => {
    const tool = contentTool(planContent(bakery()), bakery());
    const properties = tool.input_schema.properties as Record<string, unknown>;
    expect(Object.keys(properties)).toEqual(
      expect.arrayContaining(["faq", "cta"]),
    );
    const none = contentTool(planContent(onePage()), onePage());
    expect(Object.keys(none.input_schema.properties as object)).not.toContain(
      "cta",
    );
  });
});

describe("the FAQ and CTA in the spec", () => {
  it("are valid sections with the template's variants, ids and anchors from code", () => {
    const { spec } = build(bakery());
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
    const faq = sectionOf(spec, "sec_home_faq");
    expect(faq).toMatchObject({
      type: "faq",
      variant: "accordion",
      anchorId: "faq",
      visible: true,
      media: [],
    });
    const cta = sectionOf(spec, "sec_home_cta");
    expect(cta).toMatchObject({
      type: "cta",
      variant: "banner",
      anchorId: "cta",
      content: {
        primaryButton: {
          label: "Get in touch",
          target: { kind: "page", pageId: "page_contact" },
        },
      },
    });
    expect(spec.pages[0]?.sections.map((s) => s.type)).toEqual([
      "hero",
      "faq",
      "cta",
      "footer",
    ]);
  });

  it("are drawn by the renderer: the questions, the answers and the button", () => {
    const { spec } = build(bakery());
    const [home] = renderSiteHtml(spec, {
      sectionCss: readSectionCss(),
      links: "root",
      fonts: "none",
    });
    const html = home?.html ?? "";
    expect(html).toContain("<details");
    expect(html).toContain("Do you bake every day?");
    expect(html).toContain("Get in touch");
  });
});

describe("rewriting one FAQ or CTA section (P3.6)", () => {
  it("names their slots and their labels on the generation screen", () => {
    const { spec } = build(bakery());
    expect(slotOf(sectionOf(spec, "sec_home_faq"))).toBe("faq");
    expect(slotOf(sectionOf(spec, "sec_home_cta"))).toBe("cta");
    expect(sectionLabel("faq")).toBe("questions");
    expect(sectionLabel("cta")).toBe("call to action");
  });

  it("asks for the CTA's button label, since a CTA always has a button", () => {
    const schema = generatedContentSchema(planSection("cta"), bakery());
    expect(Object.keys(schema.shape)).toEqual(["cta"]);
    expect(schema.safeParse(input("section-cta")).success).toBe(true);
  });

  it("replaces the FAQ's text only: id, variant, anchor, style and visibility stay", () => {
    const { spec } = build(bakery());
    const stored = sectionSchema.parse({
      ...sectionOf(spec, "sec_home_faq"),
      variant: "list",
      visible: false,
      style: { headingSize: "xl" },
    });
    const content = generatedContentSchema(planSection("faq"), bakery()).parse(
      input("section-faq"),
    );
    const next = applySectionContent(stored, content);
    expect(next).toMatchObject({
      id: "sec_home_faq",
      variant: "list",
      visible: false,
      anchorId: "faq",
      style: { headingSize: "xl" },
    });
    if (next.type !== "faq") throw new Error("not an FAQ");
    expect(next.content.items).toEqual(
      (input("section-faq").faq as { items: unknown[] }).items,
    );
  });

  it("keeps the CTA button's target and its visual, and gives it the new label", () => {
    const { spec } = build(bakery());
    const original = sectionOf(spec, "sec_home_cta");
    if (original.type !== "cta") throw new Error("not a CTA");
    const stored = sectionSchema.parse({
      ...original,
      media: ["img_1"],
      content: {
        ...original.content,
        visual: "img_1",
        secondaryButton: {
          label: "Our menu",
          target: { kind: "page", pageId: "page_services" },
        },
      },
    });
    const content = generatedContentSchema(planSection("cta"), bakery()).parse(
      input("section-cta"),
    );
    const next = applySectionContent(stored, content);
    if (next.type !== "cta") throw new Error("not a CTA");
    const written = input("section-cta").cta as Record<string, string>;
    expect(next.content).toEqual({
      heading: written.heading,
      body: written.body,
      primaryButton: {
        label: written.buttonLabel,
        target: { kind: "page", pageId: "page_contact" },
      },
      secondaryButton: {
        label: "Our menu",
        target: { kind: "page", pageId: "page_services" },
      },
      visual: "img_1",
    });
    expect(next.media).toEqual(["img_1"]);
  });
});
