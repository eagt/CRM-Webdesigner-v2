import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { questionnaireAnswersSchema } from "@/spec";
import type { Database } from "@/types/database.types";
import { getProjectAccess } from "./access";
import { createSiteFromAnswers } from "./questionnaire-repository";
import { SiteRepositoryError } from "./sites";

/**
 * A client completes the questionnaire (P5.9). The answers are saved as
 * version 1 of a new site in the project they were invited to
 * (`createSiteFromAnswers`), and NOTHING else happens: no AI is called, no
 * limit is spent, nothing is written. The team starts the writing later
 * (P5.10), from the stored answers, within the per-site limits. This module
 * imports nothing from `src/ai`, and `tests/crm/client-questionnaire.test.ts`
 * holds that in place.
 *
 * Who may: an administrator, or a team member or client assigned to the
 * project, in the organisation the actor belongs to. The organisation, the
 * author and the project's membership come from the session, never the
 * request; only the project and the answers do, and the project is checked.
 *
 * One submission per project: a client's questionnaire makes the project's
 * first site, so a project that already has a live site answers
 * `already_done` and nothing is written (a second click, a second tab, or a
 * project the team already started). Archived sites do not count.
 */

type Db = SupabaseClient<Database>;

export type ClientSubmitFailure =
  "invalid" | "not_allowed" | "not_found" | "already_done" | "failed";

export type ClientSubmitOutcome =
  { ok: true; siteId: string } | { ok: false; code: ClientSubmitFailure };

const requestSchema = z.object({
  projectId: z.uuid(),
  answers: questionnaireAnswersSchema,
});

export interface ClientSubmitActor {
  db: Db;
  organisationId: string;
  /** The person submitting: the author of version 1. */
  authorId: string;
}

export async function submitClientAnswers(
  actor: ClientSubmitActor,
  request: unknown,
): Promise<ClientSubmitOutcome> {
  const parsed = requestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const { projectId, answers } = parsed.data;
  try {
    const project = await actor.db
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .eq("organisation_id", actor.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (project.error) return { ok: false, code: "failed" };
    // A project of another organisation is "not found", not "not allowed":
    // its existence is not for this person to learn.
    if (!project.data) return { ok: false, code: "not_found" };

    const access = await getProjectAccess(actor.db, {
      organisationId: actor.organisationId,
      projectId,
      userId: actor.authorId,
    });
    if (!access || !(access.role === "admin" || access.assigned)) {
      return { ok: false, code: "not_allowed" };
    }

    const existing = await actor.db
      .from("sites")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("organisation_id", actor.organisationId)
      .is("archived_at", null);
    if (existing.error) return { ok: false, code: "failed" };
    if ((existing.count ?? 0) > 0) return { ok: false, code: "already_done" };

    const site = await createSiteFromAnswers(actor.db, {
      organisationId: actor.organisationId,
      projectId,
      authorId: actor.authorId,
      answers,
    });
    return { ok: true, siteId: site.id };
  } catch (error) {
    if (error instanceof SiteRepositoryError && error.code === "invalid") {
      return { ok: false, code: "invalid" };
    }
    return { ok: false, code: "failed" };
  }
}

/**
 * Whether the project already has its questionnaire done (a live site), for the
 * page to say so instead of showing the form again.
 */
export async function questionnaireDone(
  db: Db,
  input: { organisationId: string; projectId: string },
): Promise<boolean> {
  const { count } = await db
    .from("sites")
    .select("id", { count: "exact", head: true })
    .eq("project_id", input.projectId)
    .eq("organisation_id", input.organisationId)
    .is("archived_at", null);
  return (count ?? 0) > 0;
}
