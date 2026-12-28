import type { DnsRecord } from "./host";

/**
 * The two seams of custom domains (P11.3). Each has a real adapter and a free
 * local one (`adapters.ts`); tests pass fakes.
 */

/** Reads DNS. `txt` answers the values at a name, or `[]` when there are none; a resolver outage throws. */
export interface DnsResolver {
  txt(name: string): Promise<string[]>;
}

/** What hosting says about a host. */
export type HostingStatus =
  | { connected: false }
  | {
      connected: true;
      /** DNS reaches us and a certificate can be issued. */
      pointsHere: boolean;
      /** The name is a bare (apex) domain, so it needs an A record, not a CNAME. */
      apex: boolean;
      /** The records to create so the name reaches us. */
      records: DnsRecord[];
    };

export type DomainHostErrorCode =
  /** Another project (or account) already holds the domain. */
  | "taken-elsewhere"
  /** Hosting refused the request (bad name, no access). */
  | "rejected"
  /** Hosting is down, slow or rate limiting; try again later. */
  | "unavailable";

export class DomainHostError extends Error {
  constructor(
    readonly code: DomainHostErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DomainHostError";
  }
}

/** Connects a verified domain to the hosting that serves the sites. */
export interface DomainHost {
  /** Idempotent: attaching a host that is attached returns its status. */
  attach(host: string): Promise<HostingStatus>;
  status(host: string): Promise<HostingStatus>;
  /** A host that is already gone is not an error. */
  detach(host: string): Promise<void>;
}
