import { questionnaireAnswersSchema, type QuestionnaireAnswers } from "@/spec";
import bakeryJson from "../fixtures/questionnaire/bakery.json";
import minimalJson from "../fixtures/questionnaire/minimal.json";

export const bakery = (): QuestionnaireAnswers =>
  questionnaireAnswersSchema.parse(structuredClone(bakeryJson));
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
