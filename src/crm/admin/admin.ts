import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PROVIDER_KINDS, localServiceAllowed } from "@/ai";
import type { Database } from "@/types/database.types";
import {
  AccessError,
  CAPABILITIES,
  assignToCompany,
  getCompanyAccess,
  removeFromCompany,
  setCapabilities,
  setSectionGrants,
  type Capability,
} from "../access";
import { listCompanies, listSites } from "../archive";
import {
  ProviderSettingsError,
  clearAiProviderSettings,
  getAiProviderSettings,
  saveAiProviderSettings,
  type ProviderSettingsView,
} from "../ai-provider-settings-repository";
import type { Role } from "../auth/membership";
import { getSite } from "../site-repository";

/**
 * What an administrator can do about people, access and the AI provider
 * (P5.6), as plain functions of an `AdminContext`. The server actions
 * (`actions.ts`) resolve the signed-in administrator into a context; nothing
 * here looks at a session, so everything is tested against the real database
 * without a request. Every function works only inside the context's
 * organisation, and every write goes through the repositories that already
 * hold the rules (`access.ts`, `ai-provider-settings-repository.ts`).
 *
 * Server code only (a `service_role` client). Never return a database row to a
 * screen: the views below carry only what a screen shows, and the AI key is
 * never in one.
 */

type Db = SupabaseClient<Database>;

export interface AdminContext {
  db: Db;
  organisationId: string;
  /** The administrator, for "who gave this access". */
  adminId: string;
}

export type AdminErrorCode =
  | "invalid"
  | "not_found"
  /** The organisation would be left with no administrator. */
  | "last_admin"
  /** Administrators have every company: nothing to assign. */
  | "admin_has_everything"
  /** A person who may delete cannot become a client. */
  | "has_delete_right"
  | "failed";

export class AdminError extends Error {
  constructor(
    readonly code: AdminErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "AdminError";
  }
}

const uuid = z.uuid();
const roleSchema = z.enum(["admin", "team", "client"]);

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export interface Person {
  userId: string;
  /** From Auth; `null` when it cannot be read. */
  email: string | null;
  role: Role;
}

const ROLE_ORDER: Record<Role, number> = { admin: 0, team: 1, client: 2 };

/** Everyone in the organisation: administrators first, then by address. */
export async function listPeople(ctx: AdminContext): Promise<Person[]> {
  const { data, error } = await ctx.db
    .from("memberships")
    .select("user_id, role")
    .eq("organisation_id", ctx.organisationId);
  if (error)
    throw new AdminError("failed", "Reading the people failed", {
      cause: error,
    });
  const people = await Promise.all(
    (data ?? []).map(async (row): Promise<Person | null> => {
      const role = roleSchema.safeParse(row.role);
      if (!role.success) return null;
      const user = await ctx.db.auth.admin
        .getUserById(row.user_id)
        .catch(() => null);
      return {
        userId: row.user_id,
        email: user?.data.user?.email ?? null,
        role: role.data,
      };
    }),
  );
  return people
    .filter((p): p is Person => p !== null)
    .sort(
      (a, b) =>
        ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
        (a.email ?? "").localeCompare(b.email ?? "") ||
        a.userId.localeCompare(b.userId),
    );
}

/** One member of the organisation, or `not_found`. */
export async function getPerson(
  ctx: AdminContext,
  userId: string,
): Promise<Person> {
  if (!uuid.safeParse(userId).success) {
    throw new AdminError("not_found", "No such person");
  }
  const found = (await listPeople(ctx)).find((p) => p.userId === userId);
  if (!found) throw new AdminError("not_found", "No such person");
  return found;
}

/**
 * Change a member's role. The last administrator cannot be changed away from
 * administrator, and a person who holds the right to delete on any company
 * cannot become a client until it is taken away (the database says so too).
 */
export async function changeRole(
  ctx: AdminContext,
  input: { userId: string; role: unknown },
): Promise<void> {
  const role = roleSchema.safeParse(input.role);
  if (!role.success || !uuid.safeParse(input.userId).success) {
    throw new AdminError("invalid", "The role is not valid");
  }
  const person = await getPerson(ctx, input.userId);
  if (person.role === role.data) return;
  if (person.role === "admin") {
    const { count, error } = await ctx.db
      .from("memberships")
      .select("user_id", { count: "exact", head: true })
      .eq("organisation_id", ctx.organisationId)
      .eq("role", "admin");
    if (error)
      throw new AdminError("failed", "Counting administrators failed", {
        cause: error,
      });
    if ((count ?? 0) <= 1) {
      throw new AdminError(
        "last_admin",
        "The organisation needs an administrator",
      );
    }
  }
  const { error } = await ctx.db
    .from("memberships")
    .update({ role: role.data })
    .eq("organisation_id", ctx.organisationId)
    .eq("user_id", input.userId);
  if (error) {
    // restrict_violation from the trigger: a person who may delete as a client.
    if (error.code === "23001") {
      throw new AdminError(
        "has_delete_right",
        "Take away the right to delete first",
        { cause: error },
      );
    }
    throw new AdminError("failed", "Changing the role failed", {
      cause: error,
    });
  }
}

// ---------------------------------------------------------------------------
// One person's access: companies, rights, sections
// ---------------------------------------------------------------------------

export interface SectionChoice {
  id: string;
  /** "Page title: Section type", for the checkbox. */
  label: string;
}

export interface SiteAccess {
  siteId: string;
  /** The site's name (from its current spec). */
  name: string;
  sections: SectionChoice[];
  /** The sections the person is limited to, or `null` for every section. */
  limit: string[] | null;
}

export interface CompanyAccessView {
  companyId: string;
  companyName: string;
  assigned: boolean;
  capabilities: Capability[];
  sites: SiteAccess[];
}

/** The live companies of the organisation, with this person's access to each. */
export async function loadPersonAccess(
  ctx: AdminContext,
  userId: string,
): Promise<{ person: Person; companies: CompanyAccessView[] }> {
  const person = await getPerson(ctx, userId);
  const companies = await listCompanies(ctx.db, {
    organisationId: ctx.organisationId,
  });
  const views: CompanyAccessView[] = [];
  for (const company of companies) {
    const access = await getCompanyAccess(ctx.db, {
      organisationId: ctx.organisationId,
      companyId: company.id,
      userId,
    });
    const sites: SiteAccess[] = [];
    for (const site of await listSites(ctx.db, {
      organisationId: ctx.organisationId,
      companyId: company.id,
    })) {
      const current = await getSite(ctx.db, {
        organisationId: ctx.organisationId,
        siteId: site.id,
      }).catch(() => null);
      if (!current) continue;
      const spec = current.current.spec;
      sites.push({
        siteId: site.id,
        name: spec.meta.name,
        sections: spec.pages.flatMap((page) =>
          page.sections.map((s) => ({
            id: s.id,
            label: `${page.title}: ${s.type}`,
          })),
        ),
        limit: access?.sectionGrants[site.id] ?? null,
      });
    }
    views.push({
      companyId: company.id,
      companyName: company.name,
      assigned: access?.assigned ?? false,
      capabilities: access?.capabilities ?? [],
      sites,
    });
  }
  return { person, companies: views };
}

const accessInput = z.object({
  userId: uuid,
  companyId: uuid,
  assigned: z.boolean(),
  capabilities: z.array(z.enum(CAPABILITIES)),
  /** Site id → the sections to limit the person to (an empty list: no limit). */
  limits: z.record(uuid, z.array(z.string())),
});

/**
 * Set one person's access to one company in one go: on or off the company,
 * exactly these capabilities, and exactly these section limits per site. A
 * client gets the assignment only: no capabilities, no limits. An
 * administrator has everything and nothing to set. Taking a person off the
 * company removes their rights and limits there.
 */
export async function savePersonAccess(
  ctx: AdminContext,
  input: unknown,
): Promise<void> {
  const parsed = accessInput.safeParse(input);
  if (!parsed.success)
    throw new AdminError("invalid", "The access is not valid");
  const i = parsed.data;
  const person = await getPerson(ctx, i.userId);
  if (person.role === "admin") {
    throw new AdminError(
      "admin_has_everything",
      "An administrator has every company",
    );
  }
  const base = {
    organisationId: ctx.organisationId,
    companyId: i.companyId,
    userId: i.userId,
  };
  try {
    if (!i.assigned) {
      await removeFromCompany(ctx.db, {
        companyId: i.companyId,
        userId: i.userId,
      });
      return;
    }
    await assignToCompany(ctx.db, { ...base, assignedBy: ctx.adminId });
    const isTeam = person.role === "team";
    await setCapabilities(ctx.db, {
      ...base,
      capabilities: isTeam ? i.capabilities : [],
      grantedBy: ctx.adminId,
    });
    const sites = await listSites(ctx.db, {
      organisationId: ctx.organisationId,
      companyId: i.companyId,
      includeArchived: true,
    });
    for (const site of sites) {
      await setSectionGrants(ctx.db, {
        ...base,
        siteId: site.id,
        sectionIds: isTeam ? (i.limits[site.id] ?? []) : [],
        grantedBy: ctx.adminId,
      });
    }
  } catch (error) {
    if (error instanceof AccessError) {
      throw new AdminError(
        error.code === "invalid" ? "invalid" : "failed",
        error.message,
        { cause: error },
      );
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// The AI provider
// ---------------------------------------------------------------------------

export interface ProviderScreen {
  /** The organisation's own choice, without its key; `null` when it uses the server's Claude key. */
  current: ProviderSettingsView | null;
  /** A service on this machine may be chosen (the server setting is on). */
  localAllowed: boolean;
}

export async function loadProviderScreen(
  ctx: AdminContext,
  env: Record<string, string | undefined> = process.env,
): Promise<ProviderScreen> {
  try {
    return {
      current: await getAiProviderSettings(ctx.db, ctx.organisationId),
      localAllowed: localServiceAllowed(env),
    };
  } catch (error) {
    throw new AdminError("failed", "Reading the AI provider failed", {
      cause: error,
    });
  }
}

export type ProviderFailureCode =
  "invalid" | "key_required" | "encryption_not_configured" | "failed";

export class ProviderFormError extends Error {
  constructor(
    readonly code: ProviderFailureCode,
    /** Plain-language problems for the form, never the key. */
    readonly issues: string[],
  ) {
    super(code);
    this.name = "ProviderFormError";
  }
}

const providerInput = z.object({
  kind: z.enum(PROVIDER_KINDS),
  baseUrl: z.string().max(400).optional(),
  model: z.string().max(300).optional(),
  /** Empty or missing keeps the stored key. */
  apiKey: z.string().max(1000).optional(),
  removeKey: z.boolean().optional(),
});

/**
 * Save the organisation's AI provider from the form's values. Changing the
 * service or its address asks for the key again (`key_required`): a saved key
 * is never sent to a new address. Returns the view, never the key.
 */
export async function saveProvider(
  ctx: AdminContext,
  input: unknown,
  env?: Record<string, string | undefined>,
): Promise<ProviderSettingsView> {
  const parsed = providerInput.safeParse(input);
  if (!parsed.success)
    throw new ProviderFormError("invalid", ["The form is not valid."]);
  const i = parsed.data;
  const model = i.model?.trim() ? i.model.trim() : undefined;
  const config =
    i.kind === "claude"
      ? { kind: "claude" as const, ...(model ? { model } : {}) }
      : {
          kind: "openai_compatible" as const,
          baseUrl: i.baseUrl ?? "",
          model: model ?? "",
        };
  const typedKey = i.apiKey?.trim();
  try {
    return await saveAiProviderSettings(ctx.db, {
      organisationId: ctx.organisationId,
      authorId: ctx.adminId,
      config,
      apiKey: i.removeKey ? null : typedKey ? typedKey : undefined,
      ...(env ? { env } : {}),
    });
  } catch (error) {
    if (error instanceof ProviderSettingsError) {
      if (error.code === "invalid" || error.code === "key_required") {
        throw new ProviderFormError(error.code, error.issues);
      }
      if (error.code === "encryption_not_configured") {
        throw new ProviderFormError(error.code, [
          "Keys cannot be stored yet: the server has no encryption secret.",
        ]);
      }
    }
    throw new ProviderFormError("failed", [
      "The settings could not be saved. Try again.",
    ]);
  }
}

/** Go back to the server's Claude key; the stored choice and its key are removed. */
export async function clearProvider(ctx: AdminContext): Promise<void> {
  try {
    await clearAiProviderSettings(ctx.db, ctx.organisationId);
  } catch (error) {
    throw new AdminError("failed", "Removing the AI provider failed", {
      cause: error,
    });
  }
}
