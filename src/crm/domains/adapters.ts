import { resolveTxt } from "node:dns/promises";
import type { DnsRecord } from "./host";
import {
  DomainHostError,
  type DnsResolver,
  type DomainHost,
  type HostingStatus,
} from "./ports";

export { DomainHostError } from "./ports";

/**
 * The adapters behind the seams in `ports.ts` (P11.3).
 *
 * - `nodeDnsResolver`: the system resolver (`node:dns`). Free, no account.
 * - `vercelDomainHost`: the Vercel REST API for the project's domains. Free on
 *   the Hobby plan (50 domains a project; see `docs/going_live.md`). Needs an
 *   API token, which only the owner can create.
 * - `manualDomainHost`: the local adapter. It is never connected, so a domain
 *   proves control and then waits for the owner to connect hosting. Nothing
 *   is called.
 *
 * The token is read only from the environment and never put in a message.
 */

type Lookup = (name: string) => Promise<string[][]>;

export function nodeDnsResolver(lookup: Lookup = resolveTxt): DnsResolver {
  return {
    async txt(name) {
      try {
        return (await lookup(name)).map((chunks) => chunks.join(""));
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "ENOTFOUND" || code === "ENODATA") return [];
        throw error;
      }
    },
  };
}

export const manualDomainHost: DomainHost = {
  async attach() {
    return { connected: false };
  },
  async status() {
    return { connected: false };
  },
  async detach() {},
};

export interface VercelConfig {
  token: string;
  projectId: string;
  teamId?: string;
  fetch?: typeof fetch;
}

const API = "https://api.vercel.com";
const TIMEOUT_MS = 8_000;

type Reply = { status: number; json: Record<string, unknown> };

export function vercelDomainHost(config: VercelConfig): DomainHost {
  const doFetch = config.fetch ?? fetch;
  const team = config.teamId
    ? `teamId=${encodeURIComponent(config.teamId)}`
    : "";

  async function call(
    method: string,
    path: string,
    query = "",
    body?: unknown,
  ): Promise<Reply> {
    const qs = [query, team].filter(Boolean).join("&");
    try {
      const response = await doFetch(`${API}${path}${qs ? `?${qs}` : ""}`, {
        method,
        headers: {
          Authorization: `Bearer ${config.token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const json = (await response.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      return { status: response.status, json };
    } catch {
      throw new DomainHostError("unavailable", "Hosting could not be reached.");
    }
  }

  const project = encodeURIComponent(config.projectId);
  const domainPath = (host: string) =>
    `/v9/projects/${project}/domains/${encodeURIComponent(host)}`;

  function fail(status: number, what: string): never {
    throw new DomainHostError(
      status === 400 || status === 401 || status === 403
        ? "rejected"
        : "unavailable",
      `Hosting answered ${status} to ${what}.`,
    );
  }

  async function status(host: string): Promise<HostingStatus> {
    const found = await call("GET", domainPath(host));
    if (found.status === 404) return { connected: false };
    if (found.status !== 200) fail(found.status, "reading the domain");
    const apex = found.json.apexName === host;
    const dns = await call(
      "GET",
      `/v6/domains/${encodeURIComponent(host)}/config`,
      `projectIdOrName=${project}`,
    );
    if (dns.status !== 200) fail(dns.status, "reading the domain's DNS");
    return {
      connected: true,
      pointsHere: dns.json.misconfigured === false,
      apex,
      records: recordsFrom(host, apex, dns.json),
    };
  }

  return {
    status,
    async attach(host) {
      const added = await call("POST", `/v10/projects/${project}/domains`, "", {
        name: host,
      });
      if (added.status === 409) {
        // Already on this project is fine; on another project is not.
        const mine = await call("GET", domainPath(host));
        if (mine.status !== 200) {
          throw new DomainHostError(
            "taken-elsewhere",
            "The domain is already used by another project.",
          );
        }
      } else if (added.status !== 200) {
        fail(added.status, "adding the domain");
      }
      return status(host);
    },
    async detach(host) {
      const removed = await call("DELETE", domainPath(host));
      if (removed.status !== 200 && removed.status !== 404) {
        fail(removed.status, "removing the domain");
      }
    },
  };
}

/** The best (rank 1) value of `recommendedCNAME` or `recommendedIPv4`. */
function recommended(list: unknown): string | null {
  if (!Array.isArray(list)) return null;
  const best = [...list]
    .filter((item) => item && typeof item === "object")
    .sort((a, b) => Number(a.rank) - Number(b.rank))[0];
  const value: unknown = Array.isArray(best?.value)
    ? best.value[0]
    : best?.value;
  return typeof value === "string" && value ? value : null;
}

function recordsFrom(
  host: string,
  apex: boolean,
  config: Record<string, unknown>,
): DnsRecord[] {
  if (apex) {
    const ip = recommended(config.recommendedIPv4);
    return ip ? [{ type: "A", name: host, value: ip }] : [];
  }
  const target = recommended(config.recommendedCNAME);
  return target
    ? [{ type: "CNAME", name: host, value: target.replace(/\.$/, "") }]
    : [];
}

type Env = Record<string, string | undefined>;

/** Vercel when `VERCEL_DOMAINS_TOKEN` and `VERCEL_PROJECT_ID` are set, else the manual host. */
export function domainHostFromEnv(
  env: Env = process.env,
  fetchImpl?: typeof fetch,
): DomainHost {
  const token = env.VERCEL_DOMAINS_TOKEN?.trim();
  const projectId = env.VERCEL_PROJECT_ID?.trim();
  if (!token || !projectId) return manualDomainHost;
  const teamId = env.VERCEL_TEAM_ID?.trim();
  return vercelDomainHost({
    token,
    projectId,
    ...(teamId ? { teamId } : {}),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
}
