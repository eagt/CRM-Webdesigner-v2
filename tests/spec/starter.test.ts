import { describe, expect, it } from "vitest";
import { renderSiteHtml, type HtmlOptions } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import {
  DEFAULT_TEMPLATE,
  migrateSpec,
  questionnaireAnswersSchema,
  questionnaireSource,
  readQuestionnaireAnswers,
  SEO_DESCRIPTION_MAX,
  siteSpecSchema,
  starterSpec,
  storedQuestionnaireAnswersSchema,
  type QuestionnaireAnswers,
} from "@/spec";
import bakery from "../fixtures/questionnaire/bakery.json";
import minimal from "../fixtures/questionnaire/minimal.json";
import { at, deepFreeze, reverseKeys, validSpec } from "./helpers";

const answers = (value: unknown) => questionnaireAnswersSchema.parse(value);
const NOW = "2026-11-26T10:00:00.000Z";
const options: HtmlOptions = {
  sectionCss: readSectionCss(),
  links: "root",
  fonts: "none",
};
const input = { siteId: "pending", now: NOW, updatedBy: "user_1" };

describe("answers stored in a spec", () => {
  it("accepts valid answers and keeps them exactly", () => {
    const spec = validSpec();
    at(spec, "source").questionnaireAnswers = structuredClone(bakery);
    const parsed = siteSpecSchema.parse(spec);
    expect(parsed.source).toEqual({
      origin: "questionnaire",
      questionnaireAnswers: bakery,
    });
  });

  it("reports invalid answers at their path inside the spec", () => {
    const spec = validSpec();
    const broken = structuredClone(bakery) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- edits a path of loose JSON
    broken.business.name = "";
    broken.tone.voices = ["rude"];
    at(spec, "source").questionnaireAnswers = broken;
    const result = siteSpecSchema.safeParse(spec);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join("."))).toEqual([
      "source.questionnaireAnswers.business.name",
      "source.questionnaireAnswers.tone.voices.0",
    ]);
  });

  it("refuses an unknown key and a wrong answersVersion in versioned answers", () => {
    for (const edit of [
      (a: Record<string, unknown>) => (a.extra = 1),
      (a: Record<string, unknown>) => (a.answersVersion = 2),
    ]) {
      const value = structuredClone(bakery) as Record<string, unknown>;
      edit(value);
      expect(storedQuestionnaireAnswersSchema.safeParse(value).success).toBe(
        false,
      );
    }
  });

  it("still accepts an object with no answersVersion (answers saved before P3.2)", () => {
    for (const legacy of [
      {},
      { businessName: "Acme Bakery", tone: "warm" },
      { business: { name: "" }, nested: [1, null, { a: true }] },
    ]) {
      expect(storedQuestionnaireAnswersSchema.safeParse(legacy).success).toBe(
        true,
      );
    }
    // Not an object, or not JSON: refused as before.
    for (const bad of [null, [], "x", 3, { f: () => 1 }]) {
      expect(storedQuestionnaireAnswersSchema.safeParse(bad).success).toBe(
        false,
      );
    }
  });

  it("needs no schemaVersion bump: a version 2 spec with legacy answers still migrates", () => {
    const migrated = migrateSpec(validSpec());
    expect(migrated.schemaVersion).toBe(2);
    expect(readQuestionnaireAnswers(migrated.source)).toBeNull();
  });

  it("reads typed answers back, and null for a URL site or legacy answers", () => {
    const spec = validSpec();
    at(spec, "source").questionnaireAnswers = structuredClone(bakery);
    expect(readQuestionnaireAnswers(siteSpecSchema.parse(spec).source)).toEqual(
      answers(bakery),
    );
    expect(
      readQuestionnaireAnswers({
        origin: "url",
        sourceUrl: "https://old.example/",
      }),
    ).toBeNull();
    expect(
      readQuestionnaireAnswers({
        origin: "questionnaire",
        questionnaireAnswers: { businessName: "x" },
      }),
    ).toBeNull();
  });

  it("questionnaireSource validates, and returns a copy-safe source", () => {
    expect(questionnaireSource(answers(bakery)).origin).toBe("questionnaire");
    const bad = { ...answers(bakery), answersVersion: 9 } as unknown;
    expect(() => questionnaireSource(bad as QuestionnaireAnswers)).toThrow();
  });
});

describe("starterSpec", () => {
  it("is a valid spec for the full and the minimal answers", () => {
    for (const fixture of [bakery, minimal]) {
      const spec = starterSpec(answers(fixture), input);
      expect(siteSpecSchema.safeParse(spec).success).toBe(true);
      expect(migrateSpec(JSON.parse(JSON.stringify(spec)))).toEqual(spec);
    }
  });

  it("takes the site's name, language and SEO from the business", () => {
    const spec = starterSpec(answers(bakery), input);
    expect(spec.meta).toMatchObject({
      name: "Fennel & Flour Bakery",
      language: "en-GB",
      status: "draft",
      version: 1,
      updatedAt: NOW,
      updatedBy: "user_1",
      seo: {
        titleTemplate: "%s | Fennel & Flour Bakery",
        description: "Baked before sunrise",
      },
    });
  });

  it("uses the description when there is no tagline, cut at a word at 160 characters", () => {
    const long = `${"word ".repeat(60)}end`;
    const base = answers(minimal);
    const spec = starterSpec(
      { ...base, business: { ...base.business, description: long } },
      input,
    );
    const description = spec.meta.seo.description;
    expect(description.length).toBeLessThanOrEqual(SEO_DESCRIPTION_MAX);
    expect(description.endsWith("…")).toBe(true);
    expect(description).not.toMatch(/\s…$/);
    const short = starterSpec(answers(minimal), input).meta.seo.description;
    expect(short).toBe("Emergency and planned plumbing for homes.");
  });

  it("keeps the answers in the source, kept for re-generation", () => {
    const spec = starterSpec(answers(bakery), input);
    expect(readQuestionnaireAnswers(spec.source)).toEqual(answers(bakery));
  });

  it("makes one page per page asked for, home first with the empty slug, no sections yet", () => {
    const full = starterSpec(answers(bakery), input);
    expect(full.pages.map((p) => [p.id, p.slug, p.title])).toEqual([
      ["page_home", "", "Home"],
      ["page_about", "about", "About"],
      ["page_services", "services", "Services"],
      ["page_contact", "contact", "Contact"],
    ]);
    expect(full.pages.every((p) => p.sections.length === 0)).toBe(true);
    const only = starterSpec(answers(minimal), input);
    expect(only.pages.map((p) => p.slug)).toEqual([""]);
  });

  it("orders pages by the list of options, whatever order they were asked in", () => {
    const base = answers(bakery);
    const spec = starterSpec(
      {
        ...base,
        pages: { wanted: ["contact", "home", "about"] },
      },
      input,
    );
    expect(spec.pages.map((p) => p.slug)).toEqual(["", "about", "contact"]);
  });

  it("links every page from the header and leaves the footer empty", () => {
    const spec = starterSpec(answers(bakery), input);
    expect(spec.navigation.header).toEqual(
      spec.pages.map((p) => ({
        label: p.title,
        target: { kind: "page", pageId: p.id },
      })),
    );
    expect(spec.navigation.footer).toEqual([]);
  });

  it("uses the default template's tokens and a fresh object each call", () => {
    const a = starterSpec(answers(bakery), input);
    const b = starterSpec(answers(bakery), input);
    expect(a.design.template).toBe(DEFAULT_TEMPLATE.id);
    expect(a.design.tokens).toEqual(b.design.tokens);
    a.design.tokens.colors.primary = "#000000";
    expect(b.design.tokens.colors.primary).not.toBe("#000000");
  });

  it("is deterministic, ignores key order and does not change its input", () => {
    const frozen = deepFreeze(answers(bakery));
    const a = starterSpec(frozen, input);
    expect(starterSpec(frozen, input)).toEqual(a);
    expect(starterSpec(reverseKeys(frozen), input)).toEqual(a);
  });

  it("refuses answers that are not valid, and an unsafe id", () => {
    expect(() =>
      starterSpec({ ...answers(bakery), answersVersion: 2 } as never, input),
    ).toThrow();
    expect(() =>
      starterSpec(answers(bakery), { ...input, siteId: "not valid!" }),
    ).toThrow();
  });

  it("renders: every page of the starter site is a complete document, with no sections", () => {
    const spec = starterSpec(answers(bakery), input);
    const pages = renderSiteHtml(spec, options);
    expect(pages.map((p) => p.slug)).toEqual([
      "",
      "about",
      "services",
      "contact",
    ]);
    for (const page of pages) {
      expect(page.html).toContain("<title>");
      expect(page.html).toContain('<main id="main"');
    }
  });
});
