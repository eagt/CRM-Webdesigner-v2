import { questionnaireAnswersSchema, type QuestionnaireAnswers } from "@/spec";
import bakeryJson from "../fixtures/questionnaire/bakery.json";
import minimalJson from "../fixtures/questionnaire/minimal.json";

export const bakery = (): QuestionnaireAnswers =>
  questionnaireAnswersSchema.parse(structuredClone(bakeryJson));
/** No email, phone or location: answers saved before P3.23, never a new form. */
export const minimal = (): QuestionnaireAnswers =>
  questionnaireAnswersSchema.parse(structuredClone(minimalJson));

/** Answers edited as plain data, then parsed with the real schema. */
export function edited(
  base: QuestionnaireAnswers,
  edit: (answers: QuestionnaireAnswers) => void,
): QuestionnaireAnswers {
  const copy = structuredClone(base);
  edit(copy);
  return questionnaireAnswersSchema.parse(copy);
}

export const noSleep = (ms?: number): Promise<void> => {
  void ms;
  return Promise.resolve();
};

/**
 * A recorded whole-site answer with only the keys a plan's schema asks for.
 * The bakery recording answers the site with its own pages, which has a CTA
 * (P8.6a); a one-page plan asks for none, and the strict schema would refuse
 * it, as it refuses any key the model was not asked for.
 */
export function onlyAskedFor(
  schema: { shape: Record<string, unknown> },
  recorded: unknown,
): Record<string, unknown> {
  const asked = new Set(Object.keys(schema.shape));
  return Object.fromEntries(
    Object.entries(recorded as Record<string, unknown>).filter(([key]) =>
      asked.has(key),
    ),
  );
}
