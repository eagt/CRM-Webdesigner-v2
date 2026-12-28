import { z } from "zod";
import { reportError } from "@/monitoring";
import type { GenerationActor } from "../generation/actor";
import {
  loadSaveRights,
  publishDenialsFor,
  type Denial,
} from "../save-permission";
import { domainHostFromEnv, nodeDnsResolver } from "./adapters";
import {
  newVerificationToken,
  normalizeDomain,
  txtProves,
  verificationRecord,
  type DnsRecord,
  type DomainProblem,
} from "./host";
import {
  DomainHostError,
  type DnsResolver,
  type DomainHost,
  type HostingStatus,
} from "./ports";

/**
 * Custom domains, the server half (P11.3): plain functions that take the
 * actor, like `publishSiteFor`. `action.ts` resolves the actor.
 *
 * A domain moves through three states:
 *
 * - `pending`: added; the person has not yet created the TXT record
 *   (`_webdesigner.<host>`) that proves control. Nothing is sent to hosting
 *   and nothing is served.
 * - `verified`: the record was seen. The host is attached to hosting and now
 *   serves the site (`published_site_by_host`) once DNS reaches us.
 * - `live`: DNS was last seen pointing at our hosting, so the certificate can
 *   be issued; the site's canonical address uses this host.
 *
 * Who may: the publish right (`publishDenialsFor`: an administrator, or a team
 * member on the company with `publish`; never a client). Writes use the
 * actor's `service_role` client, scoped by organisation and site on every
 * query. One verified host belongs to one site (a partial unique index); two
 * sites may both have a pending claim, and the first to prove control wins.
 *
 * Unexpected errors go to `reportError` with a fixed `where`; "no record yet",
 * "another project holds it" and a refused request are normal answers.
 */

export const MAX_DOMAINS_PER_SITE = 10;

export interface DomainDeps {
  resolver: DnsResolver;
  host: DomainHost;
}

/** Real DNS, and Vercel when it is set up (else the manual host). */
export function defaultDomainDeps(): DomainDeps {
  return { resolver: nodeDnsResolver(), host: domainHostFromEnv() };
}

export type DomainState = "pending" | "verified" | "live";

export interface DomainView {
  id: string;
  host: string;
  state: DomainState;
  /** The record that proves control; `null` once it has been seen. */
  verification: DnsRecord | null;
  /** The records to create so the name reaches us; only while `verified`. */
  pointing: DnsRecord[];
  hosting: "connected" | "not-connected" | "unknown";
  /** `automatic`: DNS is right, hosting issues the certificate on its own. */
  ssl: "waiting" | "automatic";
}

export type DomainNotice =
  "no-record" | "hosting-taken" | "hosting-unavailable" | null;

type Failure =
  | { ok: false; reason: "not-allowed"; denied: Denial[] }
  | { ok: false; reason: "invalid"; problem: DomainProblem | "request" }
  | {
      ok: false;
      reason:
        "exists" | "limit" | "taken" | "not-found" | "signed-out" | "failed";
    };

export type AddOutcome = { ok: true; domain: DomainView } | Failure;
export type CheckOutcome =
  { ok: true; domain: DomainView; notice: DomainNotice } | Failure;
export type ListOutcome = { ok: true; domains: DomainView[] } | Failure;
export type RemoveOutcome = { ok: true } | Failure;

const siteRequest = z.object({ siteId: z.uuid() });
const addRequest = siteRequest.extend({ host: z.string().max(300) });
const domainRequest = siteRequest.extend({ domainId: z.uuid() });

type Row = {
  id: string;
  host: string;
  verification_token: string;
  verified_at: string | null;
  live_at: string | null;
};
const COLUMNS = "id, host, verification_token, verified_at, live_at";

function view(row: Row, status: HostingStatus | null): DomainView {
  const state: DomainState = row.live_at
    ? "live"
    : row.verified_at
      ? "verified"
      : "pending";
  return {
    id: row.id,
    host: row.host,
    state,
    verification:
      state === "pending"
        ? verificationRecord(row.host, row.verification_token)
        : null,
    pointing: state === "verified" && status?.connected ? status.records : [],
    hosting:
      state === "pending"
        ? "not-connected"
        : status === null
          ? "unknown"
          : status.connected
            ? "connected"
            : "not-connected",
    ssl: state === "live" ? "automatic" : "waiting",
  };
}

/** The publish right on this site: `null` when allowed. */
async function refusal(
  actor: GenerationActor,
  siteId: string,
): Promise<Failure | null> {
  const loaded = await loadSaveRights(actor.db, {
    organisationId: actor.organisationId,
    siteId,
    userId: actor.authorId,
  });
  if (loaded.kind === "no-member") {
    return { ok: false, reason: "not-allowed", denied: ["unassigned"] };
  }
  if (loaded.kind === "no-site") return { ok: false, reason: "failed" };
  const denied = publishDenialsFor(loaded.rights);
  return denied.length ? { ok: false, reason: "not-allowed", denied } : null;
}

async function findRow(
  actor: GenerationActor,
  siteId: string,
  domainId: string,
): Promise<Row | null> {
  const found = await actor.db
    .from("site_domains")
    .select(COLUMNS)
    .eq("id", domainId)
    .eq("site_id", siteId)
    .eq("organisation_id", actor.organisationId)
    .maybeSingle();
  if (found.error) throw new Error(found.error.message);
  return found.data;
}

/** The status of a host, or `null` (and a report) when hosting cannot say. */
async function hostingStatus(
  host: DomainHost,
  name: string,
): Promise<HostingStatus | null> {
  try {
    return await host.status(name);
  } catch (error) {
    await reportError(error, { where: "domains:host-status" });
    return null;
  }
}

export async function listDomainsFor(
  actor: GenerationActor,
  request: unknown,
  deps: DomainDeps = defaultDomainDeps(),
): Promise<ListOutcome> {
  const parsed = siteRequest.safeParse(request);
  if (!parsed.success)
    return { ok: false, reason: "invalid", problem: "request" };
  try {
    const refused = await refusal(actor, parsed.data.siteId);
    if (refused) return refused;
    const found = await actor.db
      .from("site_domains")
      .select(COLUMNS)
      .eq("site_id", parsed.data.siteId)
      .eq("organisation_id", actor.organisationId)
      .order("created_at")
      .order("host");
    if (found.error) throw new Error(found.error.message);
    const domains = await Promise.all(
      found.data.map(async (row) =>
        view(
          row,
          row.verified_at && !row.live_at
            ? await hostingStatus(deps.host, row.host)
            : row.live_at
              ? { connected: true, pointsHere: true, apex: false, records: [] }
              : null,
        ),
      ),
    );
    return { ok: true, domains };
  } catch (error) {
    await reportError(error, { where: "domains:list" });
    return { ok: false, reason: "failed" };
  }
}

export async function addDomainFor(
  actor: GenerationActor,
  request: unknown,
  _deps: DomainDeps = defaultDomainDeps(),
): Promise<AddOutcome> {
  void _deps;
  const parsed = addRequest.safeParse(request);
  if (!parsed.success)
    return { ok: false, reason: "invalid", problem: "request" };
  const { siteId } = parsed.data;
  try {
    const refused = await refusal(actor, siteId);
    if (refused) return refused;
    const named = normalizeDomain(parsed.data.host);
    if (!named.ok) {
      return { ok: false, reason: "invalid", problem: named.reason };
    }
    const { host } = named;

    const existing = await actor.db
      .from("site_domains")
      .select("site_id, verified_at")
      .eq("host", host)
      .eq("organisation_id", actor.organisationId);
    if (existing.error) throw new Error(existing.error.message);
    if (existing.data.some((row) => row.site_id === siteId)) {
      return { ok: false, reason: "exists" };
    }
    // Another site has proved control of it. (A host verified in another
    // organisation is caught by the unique index when this one is verified.)
    const verifiedElsewhere = await actor.db
      .from("site_domains")
      .select("id")
      .eq("host", host)
      .not("verified_at", "is", null)
      .limit(1);
    if (verifiedElsewhere.error) {
      throw new Error(verifiedElsewhere.error.message);
    }
    if (verifiedElsewhere.data.length > 0)
      return { ok: false, reason: "taken" };

    const count = await actor.db
      .from("site_domains")
      .select("id", { count: "exact", head: true })
      .eq("site_id", siteId);
    if (count.error) throw new Error(count.error.message);
    if ((count.count ?? 0) >= MAX_DOMAINS_PER_SITE) {
      return { ok: false, reason: "limit" };
    }

    const inserted = await actor.db
      .from("site_domains")
      .insert({
        organisation_id: actor.organisationId,
        site_id: siteId,
        host,
        verification_token: newVerificationToken(),
      })
      .select(COLUMNS)
      .single();
    if (inserted.error) {
      if (inserted.error.code === "23505")
        return { ok: false, reason: "exists" };
      throw new Error(inserted.error.message);
    }
    return { ok: true, domain: view(inserted.data, null) };
  } catch (error) {
    await reportError(error, { where: "domains:add" });
    return { ok: false, reason: "failed" };
  }
}

export async function checkDomainFor(
  actor: GenerationActor,
  request: unknown,
  deps: DomainDeps = defaultDomainDeps(),
): Promise<CheckOutcome> {
  const parsed = domainRequest.safeParse(request);
  if (!parsed.success)
    return { ok: false, reason: "invalid", problem: "request" };
  const { siteId, domainId } = parsed.data;
  try {
    const refused = await refusal(actor, siteId);
    if (refused) return refused;
    let row = await findRow(actor, siteId, domainId);
    if (!row) return { ok: false, reason: "not-found" };

    if (!row.verified_at) {
      let values: string[];
      try {
        values = await deps.resolver.txt(
          verificationRecord(row.host, row.verification_token).name,
        );
      } catch (error) {
        await reportError(error, { where: "domains:dns-lookup" });
        return { ok: false, reason: "failed" };
      }
      if (!txtProves(values, row.verification_token)) {
        return { ok: true, domain: view(row, null), notice: "no-record" };
      }
      const proved = await actor.db
        .from("site_domains")
        .update({ verified_at: new Date().toISOString() })
        .eq("id", row.id)
        .is("verified_at", null)
        .select(COLUMNS)
        .single();
      if (proved.error) {
        // 23505: another site proved control of this host first.
        if (proved.error.code === "23505")
          return { ok: false, reason: "taken" };
        throw new Error(proved.error.message);
      }
      row = proved.data;
    }

    // Verified: attach to hosting (idempotent) and see whether DNS reaches us.
    let status: HostingStatus | null = null;
    let notice: DomainNotice = null;
    try {
      status = await deps.host.attach(row.host);
    } catch (error) {
      if (
        error instanceof DomainHostError &&
        error.code === "taken-elsewhere"
      ) {
        notice = "hosting-taken";
      } else {
        await reportError(error, { where: "domains:host-attach" });
        notice = "hosting-unavailable";
      }
    }
    if (status) {
      const points = status.connected && status.pointsHere;
      if (points !== Boolean(row.live_at)) {
        const moved = await actor.db
          .from("site_domains")
          .update({ live_at: points ? new Date().toISOString() : null })
          .eq("id", row.id)
          .select(COLUMNS)
          .single();
        if (moved.error) throw new Error(moved.error.message);
        row = moved.data;
      }
    }
    return { ok: true, domain: view(row, status), notice };
  } catch (error) {
    await reportError(error, { where: "domains:check" });
    return { ok: false, reason: "failed" };
  }
}

export async function removeDomainFor(
  actor: GenerationActor,
  request: unknown,
  deps: DomainDeps = defaultDomainDeps(),
): Promise<RemoveOutcome> {
  const parsed = domainRequest.safeParse(request);
  if (!parsed.success)
    return { ok: false, reason: "invalid", problem: "request" };
  const { siteId, domainId } = parsed.data;
  try {
    const refused = await refusal(actor, siteId);
    if (refused) return refused;
    const row = await findRow(actor, siteId, domainId);
    if (!row) return { ok: false, reason: "not-found" };
    // Hosting first: a host left attached with no row would be stuck there.
    if (row.verified_at) {
      try {
        await deps.host.detach(row.host);
      } catch (error) {
        await reportError(error, { where: "domains:host-detach" });
        return { ok: false, reason: "failed" };
      }
    }
    const removed = await actor.db
      .from("site_domains")
      .delete()
      .eq("id", row.id)
      .eq("site_id", siteId)
      .eq("organisation_id", actor.organisationId);
    if (removed.error) throw new Error(removed.error.message);
    return { ok: true };
  } catch (error) {
    await reportError(error, { where: "domains:remove" });
    return { ok: false, reason: "failed" };
  }
}
