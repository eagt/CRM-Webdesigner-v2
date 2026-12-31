import { questionnaireAnswersSchema } from "@/spec";

/**
 * A way to get in touch (P3.23): answers that are sent need an email or a
 * phone number. Either is enough; a location alone is not. Without one the
 * site has no contact section and no main button.
 *
 * The rule is kept out of `questionnaireAnswersSchema` on purpose: that schema
 * also reads stored answers, and answers saved before the rule must still be
 * read, opened and rewritten. So the form (`validateStep`) and every server
 * request that takes answers from a person use this file, and everything that
 * reads stored answers uses the schema alone.
 */
export function hasContactMethod(business: {
  readonly email?: string | undefined;
  readonly phone?: string | undefined;
}): boolean {
  return Boolean(business.email) || Boolean(business.phone);
}

/** The answers a person sends: a new questionnaire, or saved answers they edited. */
export const submittedAnswersSchema = questionnaireAnswersSchema.refine(
  (answers) => hasContactMethod(answers.business),
  {
    path: ["business", "email"],
    message: "Give an email address or a phone number",
  },
);
