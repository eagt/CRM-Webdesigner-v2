import { isIP } from "node:net";
import type { MediaFetcher } from "./media";

/**
 * The free adapter of `MediaFetcher` (P9.2): reads each file over HTTP with
 * the platform's `fetch`. A library path (`/media/a.jpg`) is read from
 * `origin`, the address that serves the media library (the app or its
 * storage; locally `http://localhost:3000`). An absolute address comes from
 * the spec, so it is checked first, and again after each redirect, so a spec
 * cannot make our server read from a private network: http(s) only, no user
 * name or password, a host name (never an IP address), not `localhost`, a
 * single label or a local-only ending. The origin's own host is always
 * allowed. Checked by name, not by resolving it: the route that calls this
 * (P9.8) runs on the host's network, which has no private services of ours.
 */

export interface HttpMediaFetcherOptions {
  /** Where library paths are read from, e.g. `http://localhost:3000`. */
  origin: string;
  /** Default: the global `fetch`. Tests pass a fake. */
  fetch?: typeof globalThis.fetch;
}

const MAX_REDIRECTS = 3;

const LOCAL_ENDINGS = [
  ".localhost",
  ".local",
  ".internal",
  ".intranet",
  ".lan",
  ".home",
  ".corp",
  ".private",
  ".home.arpa",
];

function hostProblem(url: URL, originHost: string): string | null {
  if (url.protocol !== "https:" && url.protocol !== "http:")
    return "only http and https addresses can be read";
  if (url.username !== "" || url.password !== "")
    return "an address with a user name or password is not read";
  if (url.host === originHost) return null;
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (isIP(host.replace(/^\[|\]$/g, "")) !== 0)
    return "an IP address is not read; use a host name";
  if (
    host === "localhost" ||
    !host.includes(".") ||
    LOCAL_ENDINGS.some((ending) => host.endsWith(ending))
  )
    return `${host} is a local name`;
  return null;
}

export function httpMediaFetcher(
  options: HttpMediaFetcherOptions,
): MediaFetcher {
  const origin = new URL(options.origin);
  const fetchFn = options.fetch ?? globalThis.fetch;
  return {
    async fetch(source) {
      let url = new URL(source, origin);
      for (let hop = 0; ; hop++) {
        const problem = hostProblem(url, origin.host);
        if (problem) throw new Error(`Refused ${url.href}: ${problem}`);
        const response = await fetchFn(url, { redirect: "manual" });
        const location = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && location) {
          if (hop >= MAX_REDIRECTS)
            throw new Error(`Too many redirects from ${source}`);
          url = new URL(location, url);
          continue;
        }
        if (!response.ok)
          throw new Error(`${url.href} answered ${response.status}`);
        return new Uint8Array(await response.arrayBuffer());
      }
    },
  };
}
