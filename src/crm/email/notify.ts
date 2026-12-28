import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import type { Role } from "../auth/membership";
import { listSites } from "../archive";
import { getOrganisationSettings } from "../organisation-settings-repository";
import { drainOutbox, enqueueEmail } from "./outbox";
import { senderFromEnv } from "./registry";
import {
  renderNotification,
  type EmailBrand,
  type NotificationKind,
} from "./templates";

/**
 * Who is told what (P6.5). After a review step or a comment is saved, this
 * decides the recipients, renders one email each from our templates, writes
 * them to the outbox and then sends what is due. It runs AFTER the response
 * (`schedule.ts`), never inside the user's request, and it never throws: a
 * failure here must not undo or hide the action that caused it.
 *
 * The rule is "the other side": when a client acts, the team is told
 * (administrators, and team members assigned to the company); when the team
 * acts, the clients on the company are told. Nobody is told about their own
 * action. Who sees what is the same as `can_view_company`.
 *
 * Nothing is queued when `EMAIL_PROVIDER` is unset (email is off) or when the
 * organisation has no sender address (`organisation_settings`): the brief's
 * "email not configured: nothing may be sent".
 */

type Db = SupabaseClient<Database>;
type Env = Record<string, string | undefined>;

export type NotificationSource =
  | { type: "review_event"; id: string }
  | { type: "comment"; id: string }
  /** A text change the team rejected (P11.6): the client who sent it is told. */
  | { type: "text_edit"; id: string };

export type NotifyOutcome =
  | {
      status: "skipped";
      reason:
        "off" | "invalid" | "not_configured" | "no_recipients" | "not_found";
    }
  | {
      status: "queued";
      queued: number;
      sent: number;
      retry: number;
      failed: number;
    }
  | { status: "failed" };

interface Loaded {
  kind: NotificationKind;
  organisationId: string;
  companyId: string;
  siteId: string;
  version: number;
  actorId: string;
  excerpt: string | null;
  /** Tell this person only, instead of everyone on the other side. */
  onlyRecipientId?: string;
}

async function load(
  db: Db,
  source: NotificationSource,
): Promise<Loaded | null> {
  if (source.type === "review_event") {
    const { data } = await db
      .from("review_events")
      .select(
        "kind, organisation_id, company_id, site_id, version, actor_id, note",
      )
      .eq("id", source.id)
      .maybeSingle();
    if (!data) return null;
    const kind: NotificationKind =
      data.kind === "requested"
        ? "review_requested"
        : data.kind === "approved"
          ? "review_approved"
          : "changes_requested";
    return {
      kind,
      organisationId: data.organisation_id,
      companyId: data.company_id,
      siteId: data.site_id,
      version: data.version,
      actorId: data.actor_id,
      excerpt: data.note,
    };
  }
  if (source.type === "text_edit") {
    const { data } = await db
      .from("text_edits")
      .select(
        "status, organisation_id, company_id, site_id, base_version, decided_by, decision_note, author_id",
      )
      .eq("id", source.id)
      .maybeSingle();
    // Only a rejection is mailed; an approval shows on the screen.
    if (!data || data.status !== "rejected" || !data.decided_by) return null;
    return {
      kind: "text_edit_rejected",
      organisationId: data.organisation_id,
      companyId: data.company_id,
      siteId: data.site_id,
      version: data.base_version,
      actorId: data.decided_by,
      excerpt: data.decision_note,
      onlyRecipientId: data.author_id,
    };
  }
  const { data } = await db
    .from("review_comments")
    .select("organisation_id, company_id, site_id, version, author_id, body")
    .eq("id", source.id)
    .maybeSingle();
  if (!data) return null;
  return {
    kind: "comment_added",
    organisationId: data.organisation_id,
    companyId: data.company_id,
    siteId: data.site_id,
    version: data.version,
    actorId: data.author_id,
    excerpt: data.body,
  };
}

/** The people on the company, with their roles: every administrator, plus whoever is assigned. */
async function peopleOnCompany(
  db: Db,
  organisationId: string,
  companyId: string,
): Promise<{ userId: string; role: Role }[]> {
  const [members, assigned] = await Promise.all([
    db
      .from("memberships")
      .select("user_id, role")
      .eq("organisation_id", organisationId),
    db
      .from("company_assignments")
      .select("user_id")
      .eq("organisation_id", organisationId)
      .eq("company_id", companyId),
  ]);
  if (members.error || assigned.error) throw new Error("people query failed");
  const onCompany = new Set((assigned.data ?? []).map((row) => row.user_id));
  return (members.data ?? [])
    .filter((m) => m.role === "admin" || onCompany.has(m.user_id))
    .map((m) => ({ userId: m.user_id, role: m.role as Role }));
}

export function logoUrl(env: Env, logoPath: string | null): string | null {
  const base = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!logoPath || !base) return null;
  const path = logoPath.split("/").map(encodeURIComponent).join("/");
  return `${base.replace(/\/+$/, "")}/storage/v1/object/public/media/${path}`;
}

export function companyLink(env: Env, companyId: string): string | null {
  const base = env.APP_URL?.trim();
  if (!base) return null;
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.origin}/companies/${companyId}`;
  } catch {
    return null;
  }
}

/**
 * Queue the emails for one saved review step or comment, then send what is
 * due. Returns what happened; never throws.
 */
export async function notify(
  db: Db,
  source: NotificationSource,
  env: Env = process.env,
): Promise<NotifyOutcome> {
  try {
    const config = senderFromEnv(env);
    if (!config.ok) return { status: "skipped", reason: config.reason };

    const loaded = await load(db, source);
    if (!loaded) return { status: "skipped", reason: "not_found" };

    const [settings, company, people, sites] = await Promise.all([
      getOrganisationSettings(db, loaded.organisationId),
      db
        .from("companies")
        .select("name")
        .eq("id", loaded.companyId)
        .eq("organisation_id", loaded.organisationId)
        .maybeSingle(),
      peopleOnCompany(db, loaded.organisationId, loaded.companyId),
      listSites(db, {
        organisationId: loaded.organisationId,
        companyId: loaded.companyId,
      }),
    ]);
    if (!settings.emailSenderAddress) {
      return { status: "skipped", reason: "not_configured" };
    }
    if (!company.data) return { status: "skipped", reason: "not_found" };

    const actor = people.find((p) => p.userId === loaded.actorId);
    const actorIsClient = actor?.role === "client";
    const recipients = people.filter(
      (p) =>
        p.userId !== loaded.actorId &&
        (loaded.onlyRecipientId
          ? p.userId === loaded.onlyRecipientId
          : actorIsClient
            ? p.role !== "client"
            : p.role === "client"),
    );
    if (recipients.length === 0) {
      return { status: "skipped", reason: "no_recipients" };
    }

    const brand: EmailBrand = {
      agencyName: settings.agencyName,
      logoUrl: logoUrl(env, settings.logoPath),
      supportEmail: settings.supportEmail,
    };
    const rendered = renderNotification({
      kind: loaded.kind,
      brand,
      companyName: company.data.name,
      // Sites have no name; the portal shows them as Site 1, Site 2, oldest first.
      siteLabel: `Site ${
        Math.max(
          sites.findIndex((s) => s.id === loaded.siteId),
          0,
        ) + 1
      }`,
      version: loaded.version,
      // The client is named by its company, the agency by its name.
      actorLabel: actorIsClient ? company.data.name : settings.agencyName,
      link: companyLink(env, loaded.companyId),
      excerpt: loaded.excerpt,
    });
    const from = {
      name: settings.emailSenderName ?? settings.agencyName,
      address: settings.emailSenderAddress,
    };

    let queued = 0;
    for (const person of recipients) {
      const wrote = await enqueueEmail(db, {
        organisationId: loaded.organisationId,
        companyId: loaded.companyId,
        kind: loaded.kind,
        sourceId: source.id,
        recipientUserId: person.userId,
        from,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      if (wrote) queued += 1;
    }
    const drained = await drainOutbox(db, config.sender);
    return { status: "queued", queued, ...drained };
  } catch {
    return { status: "failed" };
  }
}
