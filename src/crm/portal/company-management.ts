import { z } from "zod";
import type { Viewer } from "./viewer";

const nameSchema = z.string().trim().min(1).max(120);
type Result = { ok: true } | { ok: false; error: string };

/** The caller must supply a viewer resolved from the authenticated session. */
export async function manageCompany(
  viewer: Viewer | null,
  input: {
    operation: "create" | "rename" | "delete" | "restore";
    companyId?: string;
    name?: string;
    previousName?: string;
  },
): Promise<Result> {
  if (
    !input ||
    typeof input !== "object" ||
    !["create", "rename", "delete", "restore"].includes(input.operation)
  )
    return { ok: false, error: "Invalid request." };
  if (!viewer || viewer.role === "client")
    return { ok: false, error: "Company unavailable." };
  if (
    input.operation !== "create" &&
    !z.uuid().safeParse(input.companyId).success
  )
    return { ok: false, error: "Company unavailable." };
  const parsed = nameSchema.safeParse(input.name);
  if (
    (input.operation === "create" || input.operation === "rename") &&
    !parsed.success
  )
    return { ok: false, error: "Enter a company name of 1 to 120 characters." };
  if (input.operation === "delete" && typeof input.name !== "string")
    return { ok: false, error: "Enter the current company name." };
  if (input.operation === "rename" && typeof input.previousName !== "string")
    return { ok: false, error: "Company changed. Refresh and try again." };
  try {
    if (input.operation === "create") {
      const made = await viewer.db
        .from("companies")
        .insert({ organisation_id: viewer.organisationId, name: parsed.data! })
        .select("id")
        .single();
      if (made.error || !made.data)
        return { ok: false, error: "Could not create company." };
      // A team member works only on companies they are assigned to, so the
      // creator is assigned to the new company at once. If that fails, the
      // empty company is removed rather than left unreachable.
      if (viewer.role === "team") {
        const assigned = await viewer.db.from("company_assignments").insert({
          organisation_id: viewer.organisationId,
          company_id: made.data.id,
          user_id: viewer.userId,
        });
        if (assigned.error) {
          await viewer.db.from("companies").delete().eq("id", made.data.id);
          return { ok: false, error: "Could not create company." };
        }
      }
      return { ok: true };
    }
    // Only an administrator, or a team member assigned to this company, may
    // change it. The answer is the same as for a company that is not there.
    if (viewer.role === "team") {
      const mine = await viewer.db
        .from("company_assignments")
        .select("company_id")
        .eq("organisation_id", viewer.organisationId)
        .eq("company_id", input.companyId!)
        .eq("user_id", viewer.userId)
        .maybeSingle();
      if (mine.error || !mine.data)
        return {
          ok: false,
          error: "Company changed or is unavailable. Refresh and try again.",
        };
    }
    let query = viewer.db
      .from("companies")
      .update(
        input.operation === "rename"
          ? { name: parsed.data! }
          : {
              archived_at:
                input.operation === "delete" ? new Date().toISOString() : null,
            },
      )
      .eq("organisation_id", viewer.organisationId)
      .eq("id", input.companyId!);
    if (input.operation === "restore")
      query = query.not("archived_at", "is", null);
    else query = query.is("archived_at", null);
    if (input.operation === "delete") query = query.eq("name", input.name!);
    if (input.operation === "rename")
      query = query.eq("name", input.previousName!);
    const { data, error } = await query.select("id");
    if (error)
      return { ok: false, error: "Could not update company. Try again." };
    if (!data?.length)
      return {
        ok: false,
        error: "Company changed or is unavailable. Refresh and try again.",
      };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not update company. Try again." };
  }
}
