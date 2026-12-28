import { randomBytes } from "node:crypto";
import { domainToASCII } from "node:url";
import { isInternalHostName, isIpAddress } from "@/spec/address";

/**
 * What a custom domain may be, and the DNS record that proves the person
 * controls it (P11.3). Pure: no network, no database.
 *
 * Proof of control is our own TXT record, `_webdesigner.<host>`, holding a
 * random token. Hosting (Vercel) marks a new domain verified as soon as it is
 * added unless another account has it, so its answer proves nothing about who
 * typed the name. A domain serves a site only after this record is seen.
 */

export type DnsRecord = {
  type: "TXT" | "A" | "CNAME";
  /** The full name to create the record at. */
  name: string;
  value: string;
};

export type DomainProblem = "empty" | "invalid" | "ip" | "reserved" | "own";

/** Hosting names a client can never own, so they can never be claimed. */
const RESERVED_SUFFIXES = [".vercel.app", ".vercel.dev", ".now.sh"] as const;

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * A typed domain as the hostname we store, or why not. Only a bare hostname is
 * accepted (no scheme, path, port or wildcard); a trailing dot is dropped and
 * an international name becomes its ASCII form. `env.APP_URL` names our own
 * address, which can never be a client's domain.
 */
export function normalizeDomain(
  input: string,
  env: Record<string, string | undefined> = process.env,
): { ok: true; host: string } | { ok: false; reason: DomainProblem } {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  if (isIpAddress(trimmed.replace(/^\[|\]$/g, ""))) {
    return { ok: false, reason: "ip" };
  }
  // Only letters, digits, dots, hyphens and non-ASCII letters get through.
  if (!/^[^\s/:@*?#%\\[\]]+$/u.test(trimmed)) {
    return { ok: false, reason: "invalid" };
  }
  const ascii = domainToASCII(trimmed.replace(/\.$/, "")).toLowerCase();
  if (!ascii || ascii.length > 253) return { ok: false, reason: "invalid" };
  const labels = ascii.split(".");
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label))) {
    return { ok: false, reason: "invalid" };
  }
  // A last label of digits only would be an address in disguise.
  if (/^\d+$/.test(labels[labels.length - 1])) {
    return { ok: false, reason: "invalid" };
  }
  if (
    isInternalHostName(ascii) ||
    RESERVED_SUFFIXES.some((suffix) => ascii.endsWith(suffix))
  ) {
    return { ok: false, reason: "reserved" };
  }
  const own = ownHost(env);
  if (own && (ascii === own || ascii.endsWith(`.${own}`))) {
    return { ok: false, reason: "own" };
  }
  return { ok: true, host: ascii };
}

/** The hostname of `APP_URL`, or `null` when it is not set or not an address. */
export function ownHost(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const raw = env.APP_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

const RECORD_LABEL = "_webdesigner";
const VALUE_PREFIX = "webdesigner-verify=";

/** The TXT record the person creates to prove they control `host`. */
export function verificationRecord(host: string, token: string): DnsRecord {
  return {
    type: "TXT",
    name: `${RECORD_LABEL}.${host}`,
    value: `${VALUE_PREFIX}${token}`,
  };
}

/** A new secret-looking token: 24 random bytes as hex. It is not a secret (it goes in public DNS) but cannot be guessed. */
export function newVerificationToken(): string {
  return randomBytes(24).toString("hex");
}

/** Does one of the TXT values found at the record's name carry the token? */
export function txtProves(values: readonly string[], token: string): boolean {
  const wanted = `${VALUE_PREFIX}${token}`;
  return values.some((value) => value.trim() === wanted);
}
