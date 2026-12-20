import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database.types";
import type { Role } from "./auth/membership";

/**
 * Who works on which company and what else they may do there (P5.2). This is
 * the data and its writes only: nothing here decides access. The policies
 * that read it are P5.3, the section check on save is P5.5, the screens are
 * P5.6. Server code only: with no policies yet, only a `service_role` client
 * can reach the tables.
 *
 * The rules the tables hold (`20261128210000_access_model.sql`):
 * - a person is assigned to a company of an organisation they are a member of;
 * - admins need no assignment (an admin has every company), so a row for one
 *   means nothing;
 * - a capability is a right beyond editing content, held per company;
 * - a person with NO section grants on a site may edit all of its sections;
 *   with ANY, only the listed ones.
 */

/** The rights a team member can be given on a company (the brief's "if granted" rows). */
export const CAPABILITIES = [
  "design_tokens",
  "add_reorder",
  "delete",
  "publish",
  "restore",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

const uuid = z.uuid();
const capabilitySchema = z.enum(CAPABILITIES);
/** The spec's own `idSchema`, so a grant can name any section id a spec can hold. */
const sectionIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

export type AccessErrorCode =
  | "invalid"
  | "not_a_member"
  | "not_assigned"
  | "wrong_company"
  | "client_cannot_delete"
  | "query_failed";

export class AccessError extends Error {
  constructor(
    readonly code: AccessErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "AccessError";
  }
}

type Db = SupabaseClient<Database>;
const FOREIGN_KEY_VIOLATION = "23503";

function parse<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AccessError("invalid", `${what} is not valid`);
  }
  return result.data;
}

function fail(
  error: { code?: string; message: string },
  foreignKeyCode: AccessErrorCode,
  what: string,
): never {
  throw new AccessError(
    error.code === FOREIGN_KEY_VIOLATION ? foreignKeyCode : "query_failed",
    `${what} failed: ${error.message}`,
    { cause: error },
  );
}

const assignInput = z.object({
  organisationId: uuid,
  companyId: uuid,
  userId: uuid,
  assignedBy: uuid.nullable().optional(),
});

/**
 * Put a member of the organisation on a company. Repeating it changes nothing.
 * `not_a_member` when the person has no membership in the organisation,
 * `wrong_company` when the company is not the organisation's.
 */
export async function assignToCompany(
  db: Db,
  input: z.input<typeof assignInput>,
): Promise<void> {
  const i = parse(assignInput, input, "The assignment");
  const { error } = await db.from("company_assignments").upsert(
    {
      organisation_id: i.organisationId,
      company_id: i.companyId,
      user_id: i.userId,
      assigned_by: i.assignedBy ?? null,
    },
    { onConflict: "company_id,user_id", ignoreDuplicates: true },
  );
  if (error) {
    // Two foreign keys can refuse: tell them apart by their name.
    const wrongCompany = error.message.includes("same_organisation");
    fail(error, wrongCompany ? "wrong_company" : "not_a_member", "Assigning");
  }
}

/**
 * Take a person off a company, and their capability and section grants there
 * with it. The grants go first (no foreign key cascades), so a failure in
 * between leaves them assigned with fewer rights, never grants without an
 * assignment.
 */
export async function removeFromCompany(
  db: Db,
  input: { companyId: string; userId: string },
): Promise<void> {
  const i = parse(
    z.object({ companyId: uuid, userId: uuid }),
    input,
    "The assignment",
  );
  for (const table of ["section_grants", "capability_grants"] as const) {
    const { error } = await db
      .from(table)
      .delete()
      .eq("company_id", i.companyId)
      .eq("user_id", i.userId);
    if (error) fail(error, "query_failed", "Removing grants");
  }
  const { error } = await db
    .from("company_assignments")
    .delete()
    .eq("company_id", i.companyId)
    .eq("user_id", i.userId);
  if (error) fail(error, "query_failed", "Removing the assignment");
}

const capabilitiesInput = z.object({
  organisationId: uuid,
  companyId: uuid,
  userId: uuid,
  capabilities: z.array(capabilitySchema).max(CAPABILITIES.length),
  grantedBy: uuid.nullable().optional(),
});

/**
 * Set exactly which capabilities a person holds on a company: the ones listed
 * are kept or added, the rest are taken away. `not_assigned` when they are not
 * on the company. A client can never hold `delete` (`client_cannot_delete`).
 * Not one transaction: the removal runs first, so a failure in between leaves
 * fewer rights, never more.
 */
export async function setCapabilities(
  db: Db,
  input: z.input<typeof capabilitiesInput>,
): Promise<void> {
  const i = parse(capabilitiesInput, input, "The capabilities");
  const wanted = [...new Set(i.capabilities)];
  const role = await roleOf(db, i.organisationId, i.userId);
  if (role === null) {
    throw new AccessError("not_a_member", "The person is not a member");
  }
  if (role === "client" && wanted.includes("delete")) {
    throw new AccessError(
      "client_cannot_delete",
      "A client can never be granted the right to delete",
    );
  }
  const keep = wanted.length ? `(${wanted.join(",")})` : "()";
  const removal = await db
    .from("capability_grants")
    .delete()
    .eq("company_id", i.companyId)
    .eq("user_id", i.userId)
    .not("capability", "in", keep);
  if (removal.error) fail(removal.error, "query_failed", "Removing rights");
  if (!wanted.length) return;
  const { error } = await db.from("capability_grants").upsert(
    wanted.map((capability) => ({
      organisation_id: i.organisationId,
      company_id: i.companyId,
      user_id: i.userId,
      capability,
      granted_by: i.grantedBy ?? null,
    })),
    { onConflict: "company_id,user_id,capability", ignoreDuplicates: true },
  );
  if (error) fail(error, "not_assigned", "Granting rights");
}

const sectionsInput = z.object({
  organisationId: uuid,
  companyId: uuid,
  siteId: uuid,
  userId: uuid,
  sectionIds: z.array(sectionIdSchema).max(500),
  grantedBy: uuid.nullable().optional(),
});

/**
 * Limit a person to exactly these sections of a site (an empty list removes
 * the limit: they may edit every section again). `not_assigned` when they are
 * not on the company, `wrong_company` when the site is not the company's.
 * Not one transaction, and the order matters: the new list is written first,
 * then what is no longer listed is removed. Removing first would be wrong,
 * because a failed write afterwards would leave no rows, which means "no
 * limit". A failure in between leaves the old and the new sections together,
 * never fewer rows than the new list.
 */
export async function setSectionGrants(
  db: Db,
  input: z.input<typeof sectionsInput>,
): Promise<void> {
  const i = parse(sectionsInput, input, "The section grants");
  const wanted = [...new Set(i.sectionIds)];
  if (wanted.length) {
    // Written first (see above); the foreign keys also check the assignment and the site.
    const { error } = await db.from("section_grants").upsert(
      wanted.map((section_id) => ({
        organisation_id: i.organisationId,
        company_id: i.companyId,
        site_id: i.siteId,
        user_id: i.userId,
        section_id,
        granted_by: i.grantedBy ?? null,
      })),
      { onConflict: "site_id,user_id,section_id", ignoreDuplicates: true },
    );
    if (error) {
      fail(
        error,
        error.message.includes("section_grants_site_fkey")
          ? "wrong_company"
          : "not_assigned",
        "Granting sections",
      );
    }
  }
  // What is no longer listed. With an empty list this removes every row: no limit.
  let removal = db
    .from("section_grants")
    .delete()
    .eq("site_id", i.siteId)
    .eq("user_id", i.userId);
  if (wanted.length) {
    removal = removal.not("section_id", "in", `(${wanted.join(",")})`);
  }
  const { error } = await removal;
  if (error) fail(error, "query_failed", "Removing section grants");
}

/** What a person may be given on a company: the data P5.3 and P5.5 read. */
export interface CompanyAccess {
  role: Role;
  /** Has an assignment row. Admins have every company whether or not they do. */
  assigned: boolean;
  capabilities: Capability[];
  /** Site id → the sections the person is limited to. A site with no entry: no limit. */
  sectionGrants: Record<string, string[]>;
}

/** The person's role, assignment and grants for one company, or `null` when they are not a member. */
export async function getCompanyAccess(
  db: Db,
  input: { organisationId: string; companyId: string; userId: string },
): Promise<CompanyAccess | null> {
  const i = parse(
    z.object({ organisationId: uuid, companyId: uuid, userId: uuid }),
    input,
    "The request",
  );
  const role = await roleOf(db, i.organisationId, i.userId);
  if (role === null) return null;
  const [assignment, caps, sections] = await Promise.all([
    db
      .from("company_assignments")
      .select("user_id")
      .eq("company_id", i.companyId)
      .eq("organisation_id", i.organisationId)
      .eq("user_id", i.userId),
    db
      .from("capability_grants")
      .select("capability")
      .eq("company_id", i.companyId)
      .eq("organisation_id", i.organisationId)
      .eq("user_id", i.userId),
    db
      .from("section_grants")
      .select("site_id, section_id")
      .eq("company_id", i.companyId)
      .eq("organisation_id", i.organisationId)
      .eq("user_id", i.userId),
  ]);
  for (const r of [assignment, caps, sections]) {
    if (r.error) fail(r.error, "query_failed", "Reading access");
  }
  const sectionGrants: Record<string, string[]> = {};
  for (const row of sections.data ?? []) {
    (sectionGrants[row.site_id] ??= []).push(row.section_id);
  }
  for (const ids of Object.values(sectionGrants)) ids.sort();
  return {
    role,
    assigned: (assignment.data ?? []).length > 0,
    capabilities: (caps.data ?? [])
      .map((r) => r.capability)
      .filter((c): c is Capability => capabilitySchema.safeParse(c).success)
      .sort(),
    sectionGrants,
  };
}

/** The ids of the companies a person is assigned to in an organisation, oldest first. */
export async function listAssignedCompanies(
  db: Db,
  input: { organisationId: string; userId: string },
): Promise<string[]> {
  const i = parse(
    z.object({ organisationId: uuid, userId: uuid }),
    input,
    "The request",
  );
  const { data, error } = await db
    .from("company_assignments")
    .select("company_id, created_at")
    .eq("organisation_id", i.organisationId)
    .eq("user_id", i.userId)
    .order("created_at", { ascending: true })
    .order("company_id", { ascending: true });
  if (error) fail(error, "query_failed", "Listing companies");
  return (data ?? []).map((r) => r.company_id);
}

async function roleOf(
  db: Db,
  organisationId: string,
  userId: string,
): Promise<Role | null> {
  const { data, error } = await db
    .from("memberships")
    .select("role")
    .eq("organisation_id", organisationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) fail(error, "query_failed", "Reading the role");
  const role = data?.role;
  return role === "admin" || role === "team" || role === "client" ? role : null;
}
