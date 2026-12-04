import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyContent, generatedContentSchema, planContent } from "@/ai";
import {
  DEFAULT_TEMPLATE,
  questionnaireAnswersSchema,
  starterSpec,
  type SiteSpec,
} from "@/spec";

/**
 * The `template-essential` dev site (P3.5): what the questionnaire path builds
 * with the first template, so the screenshot tests can look at it at every
 * width. The bakery answers as a one-page site with NO brand colour (so the
 * template's own palette shows), and the recorded (synthetic) AI text, put
 * together by the same functions the generation flow uses: `starterSpec`,
 * `planContent` and `applyContent`. No AI is called. Read at build time only,
 * like the other dev sites; it lives here and not in `tests/fixtures/spec`
 * because the other tests treat every `valid-*.json` there as a fixture.
 */
export const TEMPLATE_FIXTURE = "template-essential";

const read = (...path: string[]): unknown =>
  JSON.parse(
    readFileSync(join(process.cwd(), "tests", "fixtures", ...path), "utf8"),
  );

export function loadTemplateSite(): SiteSpec {
  const raw = structuredClone(read("questionnaire", "bakery.json")) as {
    brand: Record<string, unknown>;
  };
  // No colour and no named font: the template's palette shows, the mood sets the fonts.
  const brand: Record<string, unknown> = { ...raw.brand, fontMood: "modern" };
  delete brand.brandColor;
  delete brand.fontName;
  const answers = questionnaireAnswersSchema.parse({
    ...raw,
    pages: { wanted: ["home"] },
    brand,
  });
  const plan = planContent(answers, DEFAULT_TEMPLATE);
  const recorded = read("claude", "site-content-bakery.json") as {
    response: { toolUses: { input: unknown }[] };
  };
  const schema = generatedContentSchema(plan, answers);
  // The recording answers the site with its own pages; a one-page site asks
  // for no CTA (P8.6a), so only the keys the plan asks for are kept.
  const asked = new Set(Object.keys(schema.shape));
  const content = schema.parse(
    Object.fromEntries(
      Object.entries(
        recorded.response.toolUses[0]?.input as Record<string, unknown>,
      ).filter(([key]) => asked.has(key)),
    ),
  );
  const starter = starterSpec(answers, {
    siteId: "template-essential",
    now: "2026-11-27T10:00:00.000Z",
    updatedBy: "user_1",
    template: DEFAULT_TEMPLATE,
  });
  return applyContent(starter, answers, { content, plan }).spec;
}
