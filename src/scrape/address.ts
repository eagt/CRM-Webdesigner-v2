import { isInternalHostName, isIpAddress, isPublicIp } from "@/spec";
import { ScrapeError } from "./types";

/**
 * Where the importer may connect (P7.8). The person types an address, and the
 * site they name decides the rest: its links, its redirects, its pictures'
 * and stylesheets' addresses. None of that may reach our own network (a cloud
 * metadata service, a database, an admin page on localhost).
 *
 * `assertSafeUrl` is the check that needs no DNS: http(s), no login, a web
 * port, and a host that is a public IP address or a name that is not
 * internal-only. `checkAddress` adds DNS: every address the name resolves to
 * must be public. Every request and every redirect hop goes through both
 * (`guardedFetch`), and the default fetch checks the addresses again when it
 * connects (`pinnedFetch`), so a second DNS answer cannot slip in.
 */

/** All the IP addresses a host name resolves to. */
export type Resolver = (hostname: string) => Promise<string[]>;

/** The machine's resolver (`getaddrinfo`, as `fetch` uses), every address. */
export const systemResolver: Resolver = async (hostname) => {
  const { lookup } = await import("node:dns/promises");
  const answers = await lookup(hostname, { all: true, verbatim: true });
  return answers.map((answer) => answer.address);
};

/** The only ports a public website is read on. */
const WEB_PORTS = new Set(["", "80", "443"]);

const UNSAFE =
  "This address points inside a private network, or at a port a website does not use.";

/** The host as `URL` gives it, without a trailing dot. */
function hostOf(url: URL): string {
  return url.hostname.replace(/\.$/, "");
}

/**
 * Throws a `ScrapeError`: `invalid-url` for a scheme other than http(s) or a
 * login in the address, `unsafe-address` for a port other than 80 and 443, a
 * private or reserved IP address, or an internal-only name. A public name
 * passes here; `checkAddress` resolves it.
 */
export function assertSafeUrl(url: URL): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ScrapeError(
      "invalid-url",
      url.href,
      "Only http and https addresses can be read.",
    );
  }
  if (url.username || url.password) {
    throw new ScrapeError(
      "invalid-url",
      url.href,
      "An address with a login cannot be read.",
    );
  }
  const host = hostOf(url);
  const unsafe =
    !WEB_PORTS.has(url.port) ||
    (isIpAddress(host) ? !isPublicIp(host) : isInternalHostName(host));
  if (unsafe) throw new ScrapeError("unsafe-address", url.href, UNSAFE);
}

/** Rejects with the signal's reason (a `TimeoutError`) when it fires first. */
function untilAborted<T>(
  promise: Promise<T>,
  signal: AbortSignal | null | undefined,
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}

/**
 * The addresses `hostname` resolves to, every one of them public, or a
 * `ScrapeError`: `network` when it has none or cannot be resolved,
 * `unsafe-address` when any is private or reserved (one bad answer among good
 * ones is enough: the connection may use any of them).
 */
export async function publicAddresses(
  hostname: string,
  resolve: Resolver,
  url: string,
  signal?: AbortSignal | null,
): Promise<string[]> {
  let addresses: string[];
  try {
    addresses = await untilAborted(resolve(hostname), signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ScrapeError(
      "network",
      url,
      "The site's name could not be found.",
    );
  }
  if (addresses.length === 0) {
    throw new ScrapeError(
      "network",
      url,
      "The site's name could not be found.",
    );
  }
  if (!addresses.every(isPublicIp)) {
    throw new ScrapeError("unsafe-address", url, UNSAFE);
  }
  return addresses;
}

/**
 * The whole check of one address before it is fetched: `assertSafeUrl`, then
 * for a name, `publicAddresses`. An IP address is not resolved. Stops waiting
 * for DNS when `signal` fires (its reason is thrown, as `fetch` would).
 */
export async function checkAddress(
  url: URL,
  resolve: Resolver,
  signal?: AbortSignal | null,
): Promise<void> {
  assertSafeUrl(url);
  const host = hostOf(url);
  if (isIpAddress(host)) return;
  await publicAddresses(host, resolve, url.href, signal);
}
