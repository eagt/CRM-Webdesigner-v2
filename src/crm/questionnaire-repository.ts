import type { SupabaseClient } from "@supabase/supabase-js";
import {
  questionnaireAnswersSchema,
  readQuestionnaireAnswers,
  starterSpec,
  type QuestionnaireAnswers,
  type SiteSpec,
} from "@/spec";
import { baselineSource } from "@/ai/answers-update";
import type { Database } from "@/types/database.types";
import { createSite, getSite, saveSite } from "./site-repository";
import {
  check,
  SiteRepositoryError,
  type Site,
  type SiteVersion,
} from "./sites";

/**
 * Questionnaire answers in the spec (P3.2). The answers live in
 * `source.questionnaireAnswers` of the spec itself, so they are versioned,
 * diffed and exported with the site and are kept for re-generation. There is no
 * separate table. These functions only add the questionnaire's rules on top of
 * the site repository, which stays the only code that writes the tables.
 *
 * - `createSiteFromAnswers`: validates the answers, builds the starter spec
 *   (`starterSpec` in `@/spec`: meta, pages with no sections yet, default
 *   tokens) and creates the site and its version 1.
 * - `saveQuestionnaireAnswers`: new answers for a site made from a
 *   questionnaire, saved as the next version. Only `source` changes; the
 *   content is not regenerated here (P3.3, P3.6).
 * - `getQuestionnaireAnswers`: the typed answers of the current version, or
 *   `null` for a site from a URL or with legacy answers.
 *
 * Same errors as the site repository (`SiteRepositoryError`). Pass a
 * server-side client, as there.
 */

type Db = SupabaseClient<Database>;

/** Validates with the answers schema; the error says where (`issues`). */
function checkedAnswers(answers: unknown): QuestionnaireAnswers {
  return check(
    questionnaireAnswersSchema,
    answers,
    "The questionnaire answers",
  );
}

export async function createSiteFromAnswers(
  db: Db,
  input: {
    organisationId: string;
    companyId: string;
    authorId: string;
    answers: unknown;
    /** For tests. Defaults to the current time. */
    now?: Date;
  },
): Promise<Site> {
  const answers = checkedAnswers(input.answers);
  const spec = starterSpec(answers, {
    // The repository replaces `meta.id` with the new site's id.
    siteId: "pending",
    now: (input.now ?? new Date()).toISOString(),
    updatedBy: input.authorId,
  });
  return createSite(db, {
    organisationId: input.organisationId,
    companyId: input.companyId,
    authorId: input.authorId,
    spec,
    changeSummary: "Created from the questionnaire",
  });
}

function withNewAnswers(
  source: SiteSpec["source"],
  answers: QuestionnaireAnswers,
): SiteSpec["source"] {
  return source.origin === "questionnaire"
    ? { ...source, questionnaireAnswers: answers }
    : source;
}

export async function saveQuestionnaireAnswers(
  db: Db,
  input: {
    organisationId: string;
    siteId: string;
    /** The `version` the answers were edited from (see `saveSite`). */
    baseVersion: number;
    authorId: string;
    answers: unknown;
  },
): Promise<SiteVersion> {
  const answers = checkedAnswers(input.answers);
  const { current } = await getSite(db, {
    organisationId: input.organisationId,
    siteId: input.siteId,
  });
  if (current.spec.source.origin !== "questionnaire") {
    throw new SiteRepositoryError(
      "invalid",
      "This site was not made from a questionnaire, so it has no answers to replace",
    );
  }
  const spec: SiteSpec = {
    ...current.spec,
    // The link the buttons were written from (P3.24) stays until a rewrite.
    // A record of what the PREVIOUS answers wrote goes in first (only what is
    // missing), so a changed answer can reach an old site's contact section,
    // buttons and footer later without overwriting what the team changed.
    source: withNewAnswers(
      baselineSource(
        current.spec.source,
        readQuestionnaireAnswers(current.spec.source) ?? answers,
      ),
      answers,
    ),
  };
  return saveSite(db, {
    organisationId: input.organisationId,
    siteId: input.siteId,
    baseVersion: input.baseVersion,
    authorId: input.authorId,
    spec,
    changeSummary: "Updated the questionnaire answers",
  });
}

export async function getQuestionnaireAnswers(
  db: Db,
  input: { organisationId: string; siteId: string },
): Promise<{ answers: QuestionnaireAnswers | null; version: number }> {
  const { current } = await getSite(db, input);
  return {
    answers: readQuestionnaireAnswers(current.spec.source),
    version: current.version,
  };
}
