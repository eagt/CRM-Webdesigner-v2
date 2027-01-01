import { describe, expect, it } from "vitest";
import { applyContent, generatedContentSchema, planContent } from "@/ai";
import { renderSiteHtml, type HtmlOptions } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { siteSpecSchema, starterSpec, type QuestionnaireAnswers } from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import { deepFreeze, reverseKeys } from "../spec/helpers";
import { bakery, edited, minimal, onlyAskedFor } from "./helpers";

const starter = (answers: QuestionnaireAnswers) =>
  starterSpec(answers, {
    siteId: "pending",
    now: "2026-11-26T10:00:00.000Z",
    updatedBy: "user_1",
  });

function apply(answers: QuestionnaireAnswers, fixture: string) {
  const plan = planContent(answers);
  const content = generatedContentSchema(plan, answers).parse(
    loadClaudeFixture(fixture).response.toolUses?.[0]?.input,
  );
  return applyContent(starter(answers), answers, { content, plan });
}

describe("applyContent", () => {
  it("builds a valid spec: ids, variants, hero button, contact details and footers come from code", () => {
    const { spec } = apply(bakery(), "site-content-bakery");
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
    const byPage = Object.fromEntries(
      spec.pages.map((p) => [p.slug || "home", p.sections]),
    );
    expect(byPage.home?.map((s) => [s.id, s.type, s.variant])).toEqual([
      ["sec_home_hero", "hero", "centered"],
      // P8.6a: the FAQ, and a CTA because contact has its own page.
      ["sec_home_faq", "faq", "accordion"],
      ["sec_home_cta", "cta", "banner"],
      ["sec_home_footer", "footer", "simple"],
    ]);
    const hero = byPage.home?.[0];
    expect(hero?.type === "hero" && hero.content.primaryButton).toEqual({
      label: "Find us",
      target: { kind: "page", pageId: "page_contact" },
    });
    const contact = byPage.contact?.[0];
    expect(contact?.type === "contact" && contact.content).toEqual({
      heading: "Come and say hello",
      intro: expect.any(String),
      email: "hello@fennelandflour.example",
      phone: "+44 117 496 0123",
      address: "Bristol",
    });
    const footer = byPage.about?.at(-1);
    expect(footer?.type === "footer" && footer.content).toEqual({
      tagline: "Baked before sunrise",
      copyright: "© 2026 Fennel & Flour Bakery",
    });
  });

  it("makes every section id unique across the site, and none is hidden or has media", () => {
    const { spec } = apply(bakery(), "site-content-bakery");
    const ids = spec.pages.flatMap((p) => p.sections.map((s) => s.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const section of spec.pages.flatMap((p) => p.sections)) {
      expect(section.visible).toBe(true);
      expect(section.media).toEqual([]);
    }
  });

  it("points the hero button at an anchor when contact is on the home page", () => {
    const answers = edited(bakery(), (a) => {
      a.pages.wanted = ["home"];
    });
    const plan = planContent(answers);
    const schema = generatedContentSchema(plan, answers);
    const content = schema.parse(
      onlyAskedFor(
        schema,
        loadClaudeFixture("site-content-bakery").response.toolUses?.[0]?.input,
      ),
    );
    const { spec } = applyContent(starter(answers), answers, { content, plan });
    const sections = spec.pages[0]!.sections;
    // P8.6a: the FAQ before contact, and no CTA (contact follows right after).
    expect(sections.map((s) => s.type)).toEqual([
      "hero",
      "services",
      "about",
      "faq",
      "contact",
      "footer",
    ]);
    const hero = sections[0];
    expect(hero?.type === "hero" && hero.content.primaryButton?.target).toEqual(
      {
        kind: "anchor",
        anchorId: "contact",
      },
    );
    expect(sections[4]?.anchorId).toBe("contact");
  });

  it("has no hero button and no contact section when there are no contact details", () => {
    const { spec, warnings } = apply(minimal(), "site-content-minimal");
    const hero = spec.pages[0]?.sections[0];
    expect(hero?.type === "hero" && hero.content.primaryButton).toBeUndefined();
    expect(spec.pages[0]?.sections.some((s) => s.type === "contact")).toBe(
      false,
    );
    expect(warnings).toEqual([]);
  });

  it("warns when a contact page was asked for and has nothing to show", () => {
    const answers = edited(minimal(), (a) => {
      a.pages.wanted = ["home", "contact"];
    });
    const plan = planContent(answers);
    const content = generatedContentSchema(plan, answers).parse(
      loadClaudeFixture("site-content-minimal").response.toolUses?.[0]?.input,
    );
    const { spec, warnings } = applyContent(starter(answers), answers, {
      content,
      plan,
    });
    expect(warnings).toHaveLength(1);
    const contactPage = spec.pages.find((p) => p.slug === "contact");
    expect(contactPage?.sections.map((s) => s.type)).toEqual(["footer"]);
  });

  it("keeps the answers, tokens, navigation and page titles of the starter, and sets the SEO description", () => {
    const answers = bakery();
    const before = starter(answers);
    const { spec } = apply(answers, "site-content-bakery");
    // The same answers, plus the record of what code wrote from them.
    expect(spec.source).toEqual({
      ...before.source,
      written: expect.objectContaining({ contact: expect.any(Object) }),
    });
    expect(spec.design).toEqual(before.design);
    expect(spec.navigation).toEqual(before.navigation);
    expect(spec.pages.map((p) => [p.id, p.slug, p.title])).toEqual(
      before.pages.map((p) => [p.id, p.slug, p.title]),
    );
    expect(spec.meta.seo.description).toBe(
      "A family bakery in Bristol making sourdough, pastries and celebration cakes every morning with locally milled flour.",
    );
    expect(spec.meta.seo.titleTemplate).toBe(before.meta.seo.titleTemplate);
  });

  it("does not change the starter or the content it is given, and is deterministic", () => {
    const answers = deepFreeze(bakery());
    const plan = planContent(answers);
    const content = deepFreeze(
      generatedContentSchema(plan, answers).parse(
        loadClaudeFixture("site-content-bakery").response.toolUses?.[0]?.input,
      ),
    );
    const frozenStarter = deepFreeze(starter(answers));
    const a = applyContent(frozenStarter, answers, { content, plan });
    const b = applyContent(frozenStarter, answers, { content, plan });
    expect(a).toEqual(b);
    expect(
      applyContent(reverseKeys(frozenStarter), answers, { content, plan }).spec,
    ).toEqual(a.spec);
  });

  it("renders: every page is a complete document with its text and footer", () => {
    const { spec } = apply(bakery(), "site-content-bakery");
    const options: HtmlOptions = {
      sectionCss: readSectionCss(),
      links: "root",
      fonts: "none",
    };
    const pages = renderSiteHtml(spec, options);
    const home = pages.find((p) => p.slug === "")!.html;
    expect(home).toContain("Bread worth getting up early for");
    expect(home).toContain("© 2026 Fennel &amp; Flour Bakery");
    // New sites start as one page (P3.18), so the home page holds every page
    // as a group and its link to the contact page goes to that group
    // (P3.20c); the other pages are still written as their own documents.
    expect(spec.meta.layout).toBe("single");
    expect(home).toContain('href="#contact"');
    expect(home).not.toContain('href="/contact"');
    const contact = pages.find((p) => p.slug === "contact")!.html;
    expect(contact).toContain("hello@fennelandflour.example");
    const services = pages.find((p) => p.slug === "services")!.html;
    expect(services).toContain("Celebration cakes");
  });

  it("escapes what the model wrote when rendered (plain text, never markup)", () => {
    const answers = bakery();
    const plan = planContent(answers);
    const content = generatedContentSchema(plan, answers).parse(
      loadClaudeFixture("site-content-bakery").response.toolUses?.[0]?.input,
    );
    content.hero!.heading = 'Fish & chips "fresh" 5 < 7';
    const { spec } = applyContent(starter(answers), answers, { content, plan });
    const html = renderSiteHtml(spec, {
      sectionCss: readSectionCss(),
      links: "root",
      fonts: "none",
    })[0]!.html;
    expect(html).toContain("Fish &amp; chips");
    expect(html).not.toContain("5 < 7");
  });
});
