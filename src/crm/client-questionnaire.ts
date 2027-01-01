import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database.types";
import { getCompanyAccess } from "./access";
import { readBackClientLogo } from "./media/client-logo";
import { readBackClientPhotos } from "./media/client-photo";
import { submittedAnswersSchema } from "./questionnaire/contact";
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
 * A client's uploaded logo (X.32) and photos (P3.25b) are read back before anything is saved.
 *
 * One submission per company: a client's questionnaire makes the company's
 * first site, so a company that already has a live site answers
 * `already_done` and nothing is written (a second click, a second tab, or a
 * company the team already started). Archived sites do not count.
 */

type Db = SupabaseClient<Database>;

export type ClientSubmitFailure =
  | "invalid"
  | "not_allowed"
  | "not_found"
  | "already_done"
  | "logo_rejected"
  | "photos_rejected"
  | "failed";

export type ClientSubmitOutcome =
  { ok: true; siteId: string } | { ok: false; code: ClientSubmitFailure };

const requestSchema = z.object({
  companyId: z.uuid(),
  answers: submittedAnswersSchema,
});

export interface ClientSubmitActor {
  db: Db;
  organisationId: string;
  /** The person submitting: the author of version 1. */
  authorId: string;
  /** The storage address a client's logo must be on (X.32). */
  mediaApiUrl?: string;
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

    // X.32: a client's logo must be a file we stored for this company, and it
    // is read back here whether or not the browser asked for that. An old
    // link (`logoUrl`, no longer asked for: P3.22) is only text and no site
    // uses it.
    if (answers.brand.logo && access.role === "client") {
      const allowed = await readBackClientLogo(
        actor.db,
        {
          organisationId: actor.organisationId,
          companyId,
          apiUrl: actor.mediaApiUrl,
        },
        answers.brand.logo,
      );
      if (!allowed) return { ok: false, code: "logo_rejected" };
    }

    // P3.25b: the same for a client's photos, each a stored file of this
    // company's client-photo folder, read back, and none used twice.
    if (answers.proof?.photos && access.role === "client") {
      const allowed = await readBackClientPhotos(
        actor.db,
        {
          organisationId: actor.organisationId,
          companyId,
          apiUrl: actor.mediaApiUrl,
        },
        answers.proof.photos,
      );
      if (!allowed) return { ok: false, code: "photos_rejected" };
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
