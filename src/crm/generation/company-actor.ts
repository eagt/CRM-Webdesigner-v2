import { z } from "zod";
import type { GenerationActor } from "./actor";
import { mayStartWriting } from "./permission";

/** Resolve a company selected in a route, rechecking its existence and access on every action. */
export async function actorForCompany(
  actor: GenerationActor | null,
  companyId: string,
): Promise<GenerationActor | null> {
  if (!actor || !z.uuid().safeParse(companyId).success) return null;
  try {
    const { data, error } = await actor.db
      .from("companies")
      .select("id")
      .eq("id", companyId)
      .eq("organisation_id", actor.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (
      error ||
      !data ||
      !(await mayStartWriting(actor.db, {
        organisationId: actor.organisationId,
        companyId,
        userId: actor.authorId,
      }))
    )
      return null;
    return { ...actor, companyId };
  } catch {
    return null;
  }
}
