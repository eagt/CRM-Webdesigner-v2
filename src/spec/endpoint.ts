/**
 * Which form endpoints are allowed (core principle 2: an exported site must
 * run without our servers, so a form may only post to a third-party service).
 *
 * Rule: a BLOCK-LIST of first-party hosts, plus https. Not an allow-list of
 * providers, so a client can use any form service (Formspree, Basin,
 * Web3Forms, Getform, their own...). The cost is that we cannot prove a host
 * is a real form service, only that it is not ours.
 *
 * Judged on the URL text only: no DNS lookups (this folder never touches the
 * network). A host name that merely resolves to a private address (for example
 * `127.0.0.1.nip.io`) cannot be caught here. P9.6 re-checks every rendered
 * form at export time with these rules (`src/export/forms.ts`), also on text.
 *
 * The URL is read with the WHATWG `URL` parser, the same one browsers use, so
 * what we judge is what the browser will request. It already lower-cases the
 * host, decodes `%6c` escapes, maps full-width dots, and turns decimal, hex and
 * octal IPv4 forms (`2130706433`, `0x7f.1`) into dotted decimal.
 */

/**
 * First-party registered domains. The host itself and every subdomain of it
 * is rejected. Real host names, not secrets.
 *
 * - `supabase.co`: our hosted database and edge functions live under
 *   `<project>.supabase.co`. The project reference is not in the repo, so the
 *   whole domain is blocked. A client who runs their own Supabase function
 *   can use a form service instead.
 */
export const FIRST_PARTY_DOMAINS: readonly string[] = ["supabase.co"];

/**
 * First-party host patterns, for hosts whose names we do not control
 * (Vercel makes up the preview names). Keep in step with the Vercel project
 * (`docs/deployment.md`). Matched against the lower-case host without a
 * trailing dot.
 *
 * - `crm-webdesigner.vercel.app`: production alias.
 * - `crm-webdesigner-<hash>-<team>.vercel.app` and
 *   `crm-webdesigner-git-<branch>-<team>.vercel.app`: per-deployment and
 *   per-branch previews. Matching the project-name prefix also blocks a
 *   stranger's `crm-webdesigner-foo.vercel.app`; that false positive is
 *   accepted.
 * - `*-tonys-projects-2334a993.vercel.app`: any other project of the same
 *   Vercel team.
 *
 * When the app gets its own custom domain, add it to `FIRST_PARTY_DOMAINS`.
 */
export const FIRST_PARTY_HOST_PATTERNS: readonly RegExp[] = [
  /^crm-webdesigner(?:-[a-z0-9-]+)?\.vercel\.app$/,
  /-tonys-projects-2334a993\.vercel\.app$/,
];

/** Name endings that only exist on a private or local network. */
const LOCAL_SUFFIXES: readonly string[] = [
  "localhost",
  "local",
  "localdomain",
  "internal",
  "intranet",
  "lan",
  "home",
  "corp",
  "private",
  "home.arpa",
];

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** `host` is `domain` or a subdomain of it. Both lower-case, no trailing dot. */
function isSameOrSubdomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** Lower-case, no trailing dots (`Example.COM.` is the same host as `example.com`). */
function normaliseHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, "");
}

/**
 * Why `endpoint` cannot be a third-party form endpoint, judged without knowing
 * the site: `null` when it is fine. Not a URL at all returns `null` too; the
 * URL schema reports that.
 *
 * Checks, in order: https only; no username or password (it would be stored in
 * the spec and shipped in the exported page); a host name, not an IP address
 * (this also covers every private, loopback, link-local and IPv4-mapped range
 * and every decimal/hex/octal trick); a public-looking name (not `localhost`,
 * not a single label, not `.local`, `.internal`...); not one of ours.
 *
 * A non-default port is allowed: only the host decides who we would be
 * talking to, and `localhost:3000` is caught by the host.
 */
export function endpointProblem(endpoint: string): string | null {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") {
    return "A form endpoint must use https://";
  }
  if (url.username !== "" || url.password !== "") {
    return "A form endpoint must not contain a username or password";
  }

  const host = normaliseHost(url.hostname);
  if (host.startsWith("[") || IPV4.test(host)) {
    return `A form endpoint must use a host name, not the IP address ${host}`;
  }
  if (
    !host.includes(".") ||
    LOCAL_SUFFIXES.some((suffix) => host.endsWith(`.${suffix}`))
  ) {
    return `A form endpoint cannot point to a local or internal host (${host})`;
  }
  if (
    FIRST_PARTY_DOMAINS.some((domain) => isSameOrSubdomain(host, domain)) ||
    FIRST_PARTY_HOST_PATTERNS.some((pattern) => pattern.test(host))
  ) {
    return `A form endpoint cannot point to our own servers (${host}). Use a third-party form service such as Formspree, Basin or Web3Forms`;
  }
  return null;
}

/**
 * Why `endpoint` points at the site's own domain, or `null`. `siteDomain` is
 * `meta.domain`. The domain, a leading `www.` variant of it and every
 * subdomain are rejected, so `example.com`, `www.example.com` and
 * `forms.example.com` are all "the site itself" when `meta.domain` is either
 * `example.com` or `www.example.com`.
 */
export function ownDomainProblem(
  endpoint: string,
  siteDomain: string | undefined,
): string | null {
  if (siteDomain === undefined) return null;
  let host: string;
  try {
    host = normaliseHost(new URL(endpoint).hostname);
  } catch {
    return null;
  }
  const domain = normaliseHost(siteDomain).replace(/^www\./, "");
  if (!isSameOrSubdomain(host, domain)) return null;
  return `A form endpoint cannot point to this site's own domain (${host}), because the form would stop working when the site is exported. Use a third-party form service such as Formspree, Basin or Web3Forms`;
}
