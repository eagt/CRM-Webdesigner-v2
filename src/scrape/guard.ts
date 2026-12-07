import type { LookupAddress, LookupOptions } from "node:dns";
import { isPublicIp } from "@/spec";
import { checkAddress, systemResolver, type Resolver } from "./address";
import { ScrapeError } from "./types";

/**
 * Every request the importer makes goes through here (P7.8): pages,
 * robots.txt, stylesheets and pictures.
 *
 * - Before each request, and again before each redirect hop, the address is
 *   checked (`checkAddress`): http(s), no login, a web port, a public IP or a
 *   name whose every address is public.
 * - Redirects are never followed by `fetch` (`redirect: "manual"`): each
 *   `Location` is checked like a new address, at most `MAX_REDIRECTS` hops.
 * - The default fetch (`pinnedFetch`) connects only to addresses checked at
 *   the moment of connecting (`checkedLookup`), so a name that answers a
 *   public address to the check and a private one to the connection (DNS
 *   rebinding) is refused.
 *
 * A `fetch` passed in (tests) is called as it is after the checks; it must
 * come with a `resolve`, so a test never reaches real DNS.
 */

/** RFC 9309 asks crawlers to follow at least five; browsers allow 20. */
export const MAX_REDIRECTS = 5;

const REDIRECTS: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

export interface NetworkOptions {
  /** Instead of the default pinned fetch (tests). Needs `resolve` too. */
  fetch?: typeof globalThis.fetch;
  /** Instead of the machine's DNS (tests). */
  resolve?: Resolver;
}

export interface GuardOptions extends NetworkOptions {
  maxRedirects?: number;
  /** A redirect to an address this says yes to is not followed (X.11). */
  refuse?: (url: URL) => boolean;
}

/**
 * A `fetch` that checks every address and every redirect hop, and gives the
 * address it ended on as `response.url`. Throws a `ScrapeError`
 * (`invalid-url`, `unsafe-address`, `too-many-redirects`, `legal-page` for a
 * redirect `refuse` says yes to, `network` when a name does not resolve) or
 * what the inner fetch throws.
 */
export function guardedFetch(
  options: GuardOptions = {},
): typeof globalThis.fetch {
  if (options.fetch && !options.resolve) {
    throw new Error(
      "guardedFetch: a fetch passed in needs a resolver passed in too.",
    );
  }
  const resolve = options.resolve ?? systemResolver;
  const inner = options.fetch ?? pinnedFetch(resolve);
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;

  return async (input, init) => {
    const raw = input instanceof Request ? input.url : String(input);
    let current: URL;
    try {
      current = new URL(raw);
    } catch {
      throw new ScrapeError("invalid-url", raw, "Not a web address.");
    }
    for (let hop = 0; ; hop++) {
      await checkAddress(current, resolve, init?.signal);
      let response: Response;
      try {
        response = await inner(current.href, { ...init, redirect: "manual" });
      } catch (error) {
        // A refusal at the connection (`checkedLookup`) knows only the host.
        if (error instanceof ScrapeError) {
          throw new ScrapeError(
            error.kind,
            current.href,
            error.message,
            error.status,
          );
        }
        throw error;
      }
      const location = response.headers.get("location");
      if (!REDIRECTS.has(response.status) || location === null) {
        Object.defineProperty(response, "url", { value: current.href });
        return response;
      }
      await response.body?.cancel();
      if (hop >= maxRedirects) {
        throw new ScrapeError(
          "too-many-redirects",
          current.href,
          `The site redirected more than ${maxRedirects} times.`,
        );
      }
      try {
        current = new URL(location, current);
      } catch {
        throw new ScrapeError(
          "invalid-url",
          location,
          "The site redirected to an address that is not valid.",
        );
      }
      if (options.refuse?.(current)) {
        throw new ScrapeError(
          "legal-page",
          current.href,
          "The site redirected to a legal page.",
        );
      }
    }
  };
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

const familyOf = (address: string) => (address.includes(":") ? 6 : 4);

function wantedFamily(family: LookupOptions["family"]): 0 | 4 | 6 {
  if (family === 4 || family === "IPv4") return 4;
  if (family === 6 || family === "IPv6") return 6;
  return 0;
}

/**
 * A `lookup` for the socket (the `net.connect` signature): resolves the name
 * and refuses the connection unless every address is allowed (public by
 * default). The connection then uses one of the addresses checked here, not
 * a second DNS answer.
 */
export function checkedLookup(
  resolve: Resolver,
  allow: (address: string) => boolean = isPublicIp,
) {
  return (
    hostname: string,
    options: LookupOptions,
    callback: LookupCallback,
  ): void => {
    const url = `//${hostname}`;
    resolve(hostname).then(
      (addresses) => {
        if (addresses.length > 0 && !addresses.every(allow)) {
          callback(
            new ScrapeError(
              "unsafe-address",
              url,
              "The site's name points inside a private network.",
            ),
            "",
          );
          return;
        }
        const family = wantedFamily(options.family);
        const usable = addresses
          .map((address) => ({ address, family: familyOf(address) }))
          .filter((entry) => family === 0 || entry.family === family);
        if (usable.length === 0) {
          callback(
            new ScrapeError("network", url, "The site's name has no address."),
            "",
          );
          return;
        }
        if (options.all) callback(null, usable);
        else callback(null, usable[0]!.address, usable[0]!.family);
      },
      () =>
        callback(
          new ScrapeError(
            "network",
            url,
            "The site's name could not be found.",
          ),
          "",
        ),
    );
  };
}

/** Our own refusal, when `fetch` wraps it (`TypeError: fetch failed`, with `cause`). */
function refusalIn(error: unknown): ScrapeError | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (current instanceof ScrapeError) return current;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/**
 * The default fetch: undici's own `fetch` and `Agent` (the same package, so
 * the two always fit), whose sockets connect through `checkedLookup`.
 * Redirects are left to `guardedFetch`. `allow` is for tests only.
 */
export function pinnedFetch(
  resolve: Resolver = systemResolver,
  allow: (address: string) => boolean = isPublicIp,
): typeof globalThis.fetch {
  type Undici = typeof import("undici");
  let ready:
    | Promise<{ fetch: Undici["fetch"]; agent: InstanceType<Undici["Agent"]> }>
    | undefined;
  const load = () =>
    (ready ??= import("undici").then((undici) => ({
      fetch: undici.fetch,
      agent: new undici.Agent({
        connect: { lookup: checkedLookup(resolve, allow) },
      }),
    })));

  return async (input, init) => {
    const undici = await load();
    const url = input instanceof Request ? input.url : String(input);
    try {
      // undici's RequestInit and Response are the WHATWG shapes the global
      // ones are, declared by its own types; the casts only cross the two
      // declarations.
      const response = await undici.fetch(url, {
        ...(init as import("undici").RequestInit),
        dispatcher: undici.agent,
      });
      return response as unknown as Response;
    } catch (error) {
      throw refusalIn(error) ?? error;
    }
  };
}
