import { z } from "zod";
import type { QuestionnaireAnswers } from "@/spec";
import type { GenerationActor } from "./generation/actor";
import { siteView } from "./generation/outcome";
import type { SiteView } from "./generation/types";
import { submittedAnswersSchema } from "./questionnaire/contact";
import {
  getQuestionnaireAnswers,
  saveQuestionnaireAnswers,
} from "./questionnaire-repository";
import {
  editorRights,
  loadSaveRights,
  type SaveRights,
} from "./save-permission";
import { getSite } from "./site-repository";
import { SiteRepositoryError } from "./sites";

/**
 * Editing the questionnaire answers of a stored site (P4.11): the server half,
 * as plain functions over the actor like `saveVersionFor` (P4.7), so they are
 * tested without a request. `edit-answers-action.ts` holds the server actions.
 *
 * The organisation and the author come from the actor, never from the request.
 * Reading and saving go through `questionnaire-repository.ts`, the only code
 * that knows where the answers live; saving replaces only `source` and is
 * refused with `conflict` when the site has moved on. Nothing calls the AI:
 * writing the text again is a separate, explicit request to the generation
 * step. Both functions return an outcome and never throw.
 *
 * Answers saved before P3.23 may have no email or phone number: they are read
 * as they are, and saving asks for one, as the form does.
 *
 * Both check the person first (X.3a), with the rights a save from the editor
 * is checked against: reading is for an administrator or anyone assigned to
 * the site's company; saving is for whoever may change the site's site-wide
 * content, because the answers are part of it (so never a client, and not a
 * team member limited to some sections). A refusal is `not-found`, decided
 * before the version is compared, so it says nothing about the site.
 */

export type AnswersFailure =
  | { ok: false; reason: "conflict"; currentVersion: number | null }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "not-found" }
  | { ok: false; reason: "no-answers" }
  | { ok: false; reason: "signed-out" }
  | { ok: false; reason: "failed" };

export type ReadAnswersOutcome =
  | {
      ok: true;
      version: number;
      /** `null` for a site from a URL or with legacy answers: there is nothing to edit. */
      answers: QuestionnaireAnswers | null;
    }
  | AnswersFailure;

export type SaveAnswersOutcome =
  | {
      ok: true;
      answers: QuestionnaireAnswers;
      /** The new version, with the sections the AI can write, for the next step. */
      site: SiteView;
    }
  | AnswersFailure;

const readSchema = z.object({ siteId: z.uuid() });
const saveSchema = z.object({
  siteId: z.uuid(),
  baseVersion: z.number().int().min(1),
  answers: submittedAnswersSchema,
});

async function allowed(
  actor: GenerationActor,
  siteId: string,
  may: (rights: SaveRights) => boolean,
): Promise<boolean> {
  const loaded = await loadSaveRights(actor.db, {
    organisationId: actor.organisationId,
    siteId,
    userId: actor.authorId,
  });
  return loaded.kind === "ok" && may(loaded.rights);
}

const mayRead = (rights: SaveRights) =>
  rights.role === "admin" || rights.assigned;
const maySave = (rights: SaveRights) => editorRights(rights).siteWide;

function failure(error: unknown): AnswersFailure {
  if (error instanceof SiteRepositoryError) {
    if (error.code === "conflict") {
      return {
        ok: false,
        reason: "conflict",
        currentVersion: error.currentVersion ?? null,
      };
    }
    if (error.code === "not_found") return { ok: false, reason: "not-found" };
    // The repository refuses a site that was not made from a questionnaire
    // with `invalid`; the answers were already validated by the schema above.
    if (error.code === "invalid") return { ok: false, reason: "no-answers" };
  }
  return { ok: false, reason: "failed" };
}

export async function readAnswersFor(
  actor: GenerationActor,
  request: unknown,
): Promise<ReadAnswersOutcome> {
  const parsed = readSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  try {
    if (!(await allowed(actor, parsed.data.siteId, mayRead))) {
      return { ok: false, reason: "not-found" };
    }
    const { answers, version } = await getQuestionnaireAnswers(actor.db, {
      organisationId: actor.organisationId,
      siteId: parsed.data.siteId,
    });
    return { ok: true, answers, version };
  } catch (error) {
    return failure(error);
  }
}

export async function saveAnswersFor(
  actor: GenerationActor,
  request: unknown,
): Promise<SaveAnswersOutcome> {
  const parsed = saveSchema.safeParse(request);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { siteId, baseVersion, answers } = parsed.data;
  try {
    if (!(await allowed(actor, siteId, maySave))) {
      return { ok: false, reason: "not-found" };
    }
    const saved = await saveQuestionnaireAnswers(actor.db, {
      organisationId: actor.organisationId,
      siteId,
      baseVersion,
      authorId: actor.authorId,
      answers,
    });
    const { current } = await getSite(actor.db, {
      organisationId: actor.organisationId,
      siteId,
    });
    return {
      ok: true,
      answers,
      site: siteView(siteId, saved.version, current.spec),
    };
  } catch (error) {
    return failure(error);
  }
}
