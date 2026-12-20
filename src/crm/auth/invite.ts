import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database.types";
import { assignToCompany } from "../access";
import { findMembership, type Role } from "./membership";
import type { SignedInUser } from "./session";

/** What the invitation form sends. Untrusted until parsed. */
export const inviteRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  role: z.enum(["admin", "team", "client"]),
  /**
   * For a client (P5.9): the company to put them on, whose questionnaire the
   * link opens once they have chosen a password. An empty string is "none"
   * (a form with the choice left alone).
   */
  companyId: z
    .union([z.uuid(), z.literal("")])
    .optional()
    .transform((v) => (v ? v : undefined)),
});

/** Where a client lands after accepting: the questionnaire of one company (P5.9). */
export const questionnairePath = (companyId: string) =>
  `/companies/${companyId}/questionnaire`;

/** The only `next` the invitation flow carries: that questionnaire path, for a company id. */
export const QUESTIONNAIRE_NEXT =
  /^\/companies\/[0-9a-f-]{36}\/questionnaire$/i;

export type InviteFailure =
  "not_signed_in" | "not_allowed" | "invalid" | "exists" | "failed";

export type InviteOutcome =
  | {
      ok: true;
      email: string;
      role: Role;
      path: string;
      /** The person had an invitation waiting: this link replaces it, and their role is unchanged. */
      reissued?: boolean;
    }
  | { ok: false; code: InviteFailure };

/** The address, on this site, where a person accepts an invitation. */
export const ACCEPT_PATH = "/auth/accept";

/**
 * An invitation (P5.1). Only an administrator of an organisation can invite,
 * and only into their own organisation (taken from `memberships`, never from
 * the request).
 *
 * No email is sent: Supabase's built-in email service only reaches the
 * company's own team members, at 2 messages an hour, and a real one needs an
 * SMTP provider and an account (https://supabase.com/docs/guides/auth/auth-smtp),
 * which is not set up. Instead the server creates the person's account and a
 * one-use link (`auth.admin.generateLink`, type `invite`), and the
 * administrator passes the link on. The link's token is shown once, expires
 * (the Auth email OTP expiry, 24 hours here) and is spent when used.
 *
 * The account and the membership are created together: if the membership
 * cannot be written, the account made a moment ago is removed again, so a
 * failed invite can be repeated. An address that already has an account is
 * never touched ("exists"); one with an invitation still waiting gets a new
 * link that replaces the old one.
 */
export async function createInvite(
  db: SupabaseClient<Database>,
  inviter: SignedInUser | null,
  request: unknown,
): Promise<InviteOutcome> {
  if (!inviter) return { ok: false, code: "not_signed_in" };
  const parsed = inviteRequestSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const { email, companyId } = parsed.data;
  let { role } = parsed.data;
  if (companyId && role !== "client") return { ok: false, code: "invalid" };

  let organisationId: string;
  try {
    const membership = await findMembership(db, inviter.id);
    if (!membership || membership.role !== "admin") {
      return { ok: false, code: "not_allowed" };
    }
    organisationId = membership.organisationId;
  } catch {
    return { ok: false, code: "failed" };
  }

  const { data, error } = await db.auth.admin.generateLink({
    type: "invite",
    email,
  });
  if (error || !data?.user || !data.properties?.hashed_token) {
    // Supabase answers `email_exists` (422) for an address with an account.
    return {
      ok: false,
      code: error?.code === "email_exists" ? "exists" : "failed",
    };
  }

  const { error: memberError } = await db.from("memberships").insert({
    organisation_id: organisationId,
    user_id: data.user.id,
    role,
  });
  let reissued = false;
  if (memberError) {
    // A unique violation means this person is already a member. Supabase
    // answers `generateLink` for an invitation still waiting to be accepted
    // with the account that already exists (an accepted account is refused
    // above with `email_exists`). That account is not ours to remove: the
    // link just made replaces the earlier one (an invitation holds one token),
    // so a lost link can be made again. The role they were invited with stays.
    if (memberError.code !== "23505") {
      await db.auth.admin.deleteUser(data.user.id).catch(() => undefined);
      return { ok: false, code: "failed" };
    }
    const existing = await findMembership(db, data.user.id).catch(() => null);
    if (!existing || existing.organisationId !== organisationId) {
      return { ok: false, code: "exists" };
    }
    reissued = true;
    role = existing.role;
  }

  if (companyId) {
    // The company must be this organisation's own, and live. The person is put
    // on it so the questionnaire page is theirs (and only theirs) to open.
    try {
      const { data: company, error: companyError } = await db
        .from("companies")
        .select("id")
        .eq("id", companyId)
        .eq("organisation_id", organisationId)
        .is("archived_at", null)
        .maybeSingle();
      if (companyError || !company) {
        await undoInvite(db, data.user.id, reissued);
        return { ok: false, code: "invalid" };
      }
      await assignToCompany(db, {
        organisationId,
        companyId,
        userId: data.user.id,
        assignedBy: inviter.id,
      });
    } catch {
      await undoInvite(db, data.user.id, reissued);
      return { ok: false, code: "failed" };
    }
  }

  const query = new URLSearchParams({
    token_hash: data.properties.hashed_token,
    type: "invite",
  });
  if (companyId) query.set("next", questionnairePath(companyId));
  return {
    ok: true,
    email,
    role,
    path: `${ACCEPT_PATH}?${query.toString()}`,
    ...(reissued ? { reissued } : {}),
  };
}

/**
 * A failed company step must not leave a half-made invitation: a new account
 * and membership made a moment ago are removed again, so the invite can be
 * repeated. A reissued invitation is left as it was (the person already existed).
 */
async function undoInvite(
  db: SupabaseClient<Database>,
  userId: string,
  reissued: boolean,
): Promise<void> {
  if (reissued) return;
  await db.from("memberships").delete().eq("user_id", userId);
  await db.auth.admin.deleteUser(userId).catch(() => undefined);
}
