import { describe, expect, it } from "vitest";
import {
  applyContent,
  generateSpecFromAnswers,
  generatedContentSchema,
  planContent,
  SCRAPE_SLOTS,
  SLOTS,
} from "@/ai";
import { pageText, siteCss } from "@/renderer";
import { renderSiteHtml, type HtmlOptions } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import {
  DEFAULT_TEMPLATE,
  siteSpecSchema,
  starterSpec,
  type QuestionnaireAnswers,
  type SiteTemplate,
} from "@/spec";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import { deepFreeze } from "../spec/helpers";
import { bakery, edited, onlyAskedFor } from "./helpers";

// P3.5: the questionnaire path follows the template: section order in the
// plan, variants in the spec, tokens and template id in the starter.

const NOW = "2026-11-27T10:00:00.000Z";
const input = { siteId: "pending", now: NOW, updatedBy: "user_1" };
const onePage = () =>
  edited(bakery(), (a) => {
    a.pages.wanted = ["home"];
  });

/** A test-only template with a different order and every variant changed. */
const other: SiteTemplate = deepFreeze({
  ...structuredClone(DEFAULT_TEMPLATE),
  id: "other",
  name: "Other",
  variants: {
    hero: "background",
    about: "image-left",
    services: "list",
    features: "alternating",
    team: "list",
    testimonials: "single",
    pricing: "table",
    gallery: "masonry",
    faq: "list",
    cta: "card",
    contact: "stacked",
    footer: "columns",
  },
  sectionOrder: {
    home: ["hero", "contact", "cta", "faq", "about", "services"],
    about: ["about"],
    services: ["services"],
    contact: ["contact"],
  },
});

function build(answers: QuestionnaireAnswers, template?: SiteTemplate) {
  const plan = planContent(answers, template);
  const schema = generatedContentSchema(plan, answers);
  const content = schema.parse(
    onlyAskedFor(
      schema,
      loadClaudeFixture("site-content-bakery").response.toolUses?.[0]?.input,
    ),
  );
  const base = starterSpec(answers, {
    ...input,
    ...(template && { template }),
  });
  return { plan, ...applyContent(base, answers, { content, plan }) };
}

const types = (spec: ReturnType<typeof build>["spec"], slug = "") =>
  spec.pages.find((p) => p.slug === slug)?.sections.map((s) => s.type);

describe("the plan follows the template", () => {
  it("defaults to the first template and says so", () => {
    expect(planContent(bakery()).template).toBe(DEFAULT_TEMPLATE);
    expect(planContent(bakery(), other).template).toBe(other);
  });

  it("orders a one-page site by the template's home order", () => {
    expect(planContent(onePage()).slots).toEqual([
      "hero",
      "services",
      "about",
      "faq",
      "contact",
    ]);
    expect(planContent(onePage(), other).slots).toEqual([
      "hero",
      "contact",
      "faq",
      "about",
      "services",
    ]);
  });

  it("changes only the order: the same slots, the same button target, the same warnings", () => {
    const a = planContent(onePage());
    const b = planContent(onePage(), other);
    expect([...a.slots].sort()).toEqual([...b.slots].sort());
    expect(a.heroButton).toEqual(b.heroButton);
    expect(a.warnings).toEqual(b.warnings);
  });

  it("every slot the AI can write, on either path, is in the default template's home order", () => {
    expect([...DEFAULT_TEMPLATE.sectionOrder.home].sort()).toEqual(
      [...new Set([...SLOTS, ...SCRAPE_SLOTS])].sort(),
    );
  });

  it("puts the slots of pages with their own page on those pages", () => {
    const plan = planContent(bakery(), other);
    expect(plan.pages.map((p) => [p.slug, p.slots])).toEqual([
      ["", ["hero", "cta", "faq"]],
      ["about", ["about"]],
      ["services", ["services"]],
      ["contact", ["contact"]],
    ]);
  });

  it("is deterministic and does not change the template", () => {
    const frozen = deepFreeze(onePage());
    expect(planContent(frozen, other)).toEqual(planContent(frozen, other));
    expect(other.sectionOrder.home).toEqual([
      "hero",
      "contact",
      "cta",
      "faq",
      "about",
      "services",
    ]);
  });
});

describe("the spec follows the template", () => {
  it("uses the template's variant for every section, footers included", () => {
    for (const template of [DEFAULT_TEMPLATE, other]) {
      const { spec } = build(bakery(), template);
      const sections = spec.pages.flatMap((p) => p.sections);
      expect(sections.length).toBeGreaterThan(0);
      for (const section of sections) {
        expect(section.variant).toBe(
          template.variants[section.type as keyof typeof template.variants],
        );
      }
    }
  });

  it("puts the sections of a one-page site in the template's order, the footer last", () => {
    expect(types(build(onePage()).spec)).toEqual([
      "hero",
      "services",
      "about",
      "faq",
      "contact",
      "footer",
    ]);
    expect(types(build(onePage(), other).spec)).toEqual([
      "hero",
      "contact",
      "faq",
      "about",
      "services",
      "footer",
    ]);
  });

  it("stores the template id and its tokens under the brand", () => {
    const { spec } = build(bakery());
    expect(spec.design.template).toBe(DEFAULT_TEMPLATE.id);
    expect(spec.design.tokens.radius).toBe(DEFAULT_TEMPLATE.tokens.radius);
    expect(spec.design.tokens.colors.primary).toBe("#b45309");
    expect(build(bakery(), other).spec.design.template).toBe("other");
  });

  it("is valid with any template, and every id and anchor stays unique", () => {
    for (const template of [DEFAULT_TEMPLATE, other]) {
      const { spec } = build(onePage(), template);
      expect(siteSpecSchema.safeParse(spec).success).toBe(true);
      const ids = spec.pages.flatMap((p) => p.sections.map((s) => s.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("still points the hero button at the contact section on the home page", () => {
    const { spec } = build(onePage(), other);
    const hero = spec.pages[0]?.sections[0];
    expect(hero?.type === "hero" && hero.content.primaryButton?.target).toEqual(
      { kind: "anchor", anchorId: "contact" },
    );
    expect(
      spec.pages[0]?.sections.find((s) => s.type === "contact")?.anchorId,
    ).toBe("contact");
  });
});

describe("generateSpecFromAnswers with a template", () => {
  /** The bakery recording for a one-page site: no CTA is asked for (P8.6a). */
  const onePageAnswer = () => {
    const fixture = loadClaudeFixture("site-content-bakery");
    const use = fixture.response.toolUses![0]!;
    const { cta: _cta, ...input } = use.input as Record<string, unknown>;
    void _cta;
    return {
      ...fixture,
      response: { ...fixture.response, toolUses: [{ ...use, input }] },
    };
  };
  const run = (answers: QuestionnaireAnswers, template?: SiteTemplate) =>
    generateSpecFromAnswers({
      client: createMockClaude([onePageAnswer()]),
      answers,
      updatedBy: "user_1",
      now: new Date(NOW),
      ...(template && { template }),
    });

  it("builds the starter and the plan from the default template", async () => {
    const { spec } = await run(onePage());
    expect(spec.design.template).toBe(DEFAULT_TEMPLATE.id);
    expect(types(spec)).toEqual([
      "hero",
      "services",
      "about",
      "faq",
      "contact",
      "footer",
    ]);
  });

  it("builds the starter and the plan from the template it is given", async () => {
    const { spec } = await run(onePage(), other);
    expect(spec.design.template).toBe("other");
    expect(types(spec)).toEqual([
      "hero",
      "contact",
      "faq",
      "about",
      "services",
      "footer",
    ]);
    expect(spec.pages[0]?.sections[0]?.variant).toBe("background");
  });
});

describe("a questionnaire site made with the template, rendered", () => {
  const options: HtmlOptions = {
    sectionCss: readSectionCss(),
    links: "root",
    fonts: "none",
  };

  it("draws every page, with the sections in the template's order", () => {
    const { spec } = build(onePage());
    const pages = renderSiteHtml(spec, options);
    expect(pages).toHaveLength(1);
    const html = pages[0]?.html ?? "";
    const at = (id: string) => html.indexOf(`id="${id}"`);
    expect(at("hero")).toBeGreaterThan(-1);
    expect(at("hero")).toBeLessThan(at("services"));
    expect(at("services")).toBeLessThan(at("about"));
    expect(at("about")).toBeLessThan(at("contact"));
    expect(html.indexOf("<footer")).toBeGreaterThan(at("contact"));
    expect(html).toContain(pageText.skipToContent);
  });

  it("draws every page of a site with its own pages", () => {
    const { spec } = build(bakery());
    const pages = renderSiteHtml(spec, options);
    expect(pages.map((p) => p.slug)).toEqual([
      "",
      "about",
      "services",
      "contact",
    ]);
    for (const page of pages) expect(page.html).toContain("<main");
  });

  it("carries the template's shape and the brand's colour into the stylesheet", () => {
    const { spec } = build(bakery());
    const css = siteCss(spec.design.tokens, readSectionCss());
    expect(css).toContain("#b45309");
    expect(css).toContain(`--radius-surface`);
    expect(css).not.toContain("--radius-surface: 8px");
  });

  it("draws a site made with a template that picks other variants", () => {
    const { spec } = build(onePage(), other);
    const html = renderSiteHtml(spec, options)[0]?.html ?? "";
    expect(html).toContain("hero--background");
    expect(html).toContain("services--list");
  });
});
