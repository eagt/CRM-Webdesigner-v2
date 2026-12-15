import { z } from "zod";
import type { GenerationActor } from "./actor";
import { mayStartWriting } from "./permission";

/** Resolve a company selected in a route, rechecking its existence and access on every action. */
export async function actorForCompany(
  actor: GenerationActor | null,
  projectId: string,
): Promise<GenerationActor | null> {
  if (!actor || !z.uuid().safeParse(projectId).success) return null;
  try {
    const { data, error } = await actor.db
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .eq("organisation_id", actor.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (
      error ||
      !data ||
      !(await mayStartWriting(actor.db, {
        organisationId: actor.organisationId,
        projectId,
        userId: actor.authorId,
      }))
    )
      return null;
    return { ...actor, projectId };
  } catch {
    return null;
  }
}
