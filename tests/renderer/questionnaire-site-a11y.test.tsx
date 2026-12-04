import { afterEach, describe, expect, it } from "vitest";
import { applyContent, generatedContentSchema, planContent } from "@/ai";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import {
  DEFAULT_TEMPLATE,
  questionnaireAnswersSchema,
  starterSpec,
} from "@/spec";
import bakeryAnswers from "../fixtures/questionnaire/bakery.json";
import minimalAnswers from "../fixtures/questionnaire/minimal.json";
import bakeryContent from "../fixtures/claude/site-content-bakery.json";
import minimalContent from "../fixtures/claude/site-content-minimal.json";
import { onlyAskedFor } from "../ai/helpers";
import { expectNoA11yViolations } from "../helpers/axe";

/**
 * P3.5: a site made from the questionnaire with the first template, as the
 * complete documents the live site and the export serve, checked with axe as a
 * whole page: the bakery as a one-page site and with its own pages, and the
 * minimal answers (no contact). The recorded AI answers are synthetic.
 */
const sectionCss = readSectionCss();

const cases = [
  ["bakery, one page", bakeryAnswers, bakeryContent, ["home"]],
  [
    "bakery, own pages",
    bakeryAnswers,
    bakeryContent,
    ["home", "about", "services", "contact"],
  ],
  ["minimal, one page", minimalAnswers, minimalContent, ["home"]],
] as const;

function load(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  document.documentElement.lang = doc.documentElement.lang;
  document.head.innerHTML = doc.head.innerHTML;
  document.body.innerHTML = doc.body.innerHTML;
}

afterEach(() => {
  document.documentElement.removeAttribute("lang");
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe.each(cases)("%s, built with the template", (_name, a, c, wanted) => {
  const answers = questionnaireAnswersSchema.parse({
    ...structuredClone(a),
    pages: { wanted: [...wanted] },
  });
  const plan = planContent(answers, DEFAULT_TEMPLATE);
  const schema = generatedContentSchema(plan, answers);
  // A one-page plan asks for no CTA (P8.6a); the recording has one.
  const content = schema.parse(
    onlyAskedFor(schema, c.response.toolUses[0]?.input),
  );
  const { spec } = applyContent(
    starterSpec(answers, {
      siteId: "pending",
      now: "2026-11-27T10:00:00.000Z",
      updatedBy: "user_1",
    }),
    answers,
    { content, plan },
  );

  it.each(spec.pages.map((page) => page.slug))(
    "page '%s' has no axe violations",
    async (slug) => {
      load(
        renderPageHtml(spec, slug, {
          sectionCss,
          stylesheetHref: "site.css",
          links: "relative",
          fonts: "none",
        }),
      );
      expect(document.querySelectorAll("h1")).toHaveLength(
        document.querySelector("main h1") ? 1 : 0,
      );
      await expectNoA11yViolations(document.documentElement, {
        page: true,
        iframes: false,
      });
    },
  );
});
