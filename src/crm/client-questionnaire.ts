import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { questionnaireAnswersSchema } from "@/spec";
import type { Database } from "@/types/database.types";
import { getCompanyAccess } from "./access";
import { createSiteFromAnswers } from "./questionnaire-repository";
import { SiteRepositoryError } from "./sites";

/**
 * A client completes the questionnaire (P5.9). The answers are saved as
 * version 1 of a new site in the company they were invited to
 * (`createSiteFromAnswers`), and NOTHING else happens: no AI is called, no
 * limit is spent, nothing is written. The team starts the writing later
 * (P5.10), from the stored answers, within the per-site limits. This module
 * imports nothing from `src/ai`, and `tests/crm/client-questionnaire.test.ts`
 * holds that in place.
 *
 * Who may: an administrator, or a team member or client assigned to the
 * company, in the organisation the actor belongs to. The organisation, the
 * author and the company's membership come from the session, never the
 * request; only the company and the answers do, and the company is checked.
 *
 * One submission per company: a client's questionnaire makes the company's
 * first site, so a company that already has a live site answers
 * `already_done` and nothing is written (a second click, a second tab, or a
 * company the team already started). Archived sites do not count.
 */

type Db = SupabaseClient<Database>;

export type ClientSubmitFailure =
  "invalid" | "not_allowed" | "not_found" | "already_done" | "failed";

export type ClientSubmitOutcome =
  { ok: true; siteId: string } | { ok: false; code: ClientSubmitFailure };

const requestSchema = z.object({
  companyId: z.uuid(),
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
  const { companyId, answers } = parsed.data;
  try {
    const company = await actor.db
      .from("companies")
      .select("id")
      .eq("id", companyId)
      .eq("organisation_id", actor.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (company.error) return { ok: false, code: "failed" };
    // A company of another organisation is "not found", not "not allowed":
    // its existence is not for this person to learn.
    if (!company.data) return { ok: false, code: "not_found" };

    const access = await getCompanyAccess(actor.db, {
      organisationId: actor.organisationId,
      companyId,
      userId: actor.authorId,
    });
    if (!access || !(access.role === "admin" || access.assigned)) {
      return { ok: false, code: "not_allowed" };
    }

    const existing = await actor.db
      .from("sites")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("organisation_id", actor.organisationId)
      .is("archived_at", null);
    if (existing.error) return { ok: false, code: "failed" };
    if ((existing.count ?? 0) > 0) return { ok: false, code: "already_done" };

    const site = await createSiteFromAnswers(actor.db, {
      organisationId: actor.organisationId,
      companyId,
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
 * Whether the company already has its questionnaire done (a live site), for the
 * page to say so instead of showing the form again.
 */
export async function questionnaireDone(
  db: Db,
  input: { organisationId: string; companyId: string },
): Promise<boolean> {
  const { count } = await db
    .from("sites")
    .select("id", { count: "exact", head: true })
    .eq("company_id", input.companyId)
    .eq("organisation_id", input.organisationId)
    .is("archived_at", null);
  return (count ?? 0) > 0;
}
