import type { NetworkOptions } from "@/scrape";

/**
 * The importer's network (P7.10).
 *
 * In the app this is `{}`: every fetcher then uses the guarded, pinned fetch
 * and the machine's DNS (P7.8). Nothing else may be passed in production.
 *
 * The end-to-end tests serve a fixture site on this machine and set
 * `IMPORT_TEST_SITE_SERVER` (for example `http://127.0.0.1:3190`) on the test
 * server only. Then each request is sent to that server instead, with the
 * address it was for in `x-import-test-url`, and every name resolves to one
 * public address. The guard itself is unchanged: it still checks the scheme,
 * port, host and each redirect hop, so a private address typed in the e2e is
 * still refused. Only the socket is replaced, as the unit tests do with a fake
 * `fetch` and resolver.
 *
 * Ignored unless the server is plain http on this machine, and always ignored
 * at Vercel (`VERCEL` is set on every Vercel build and function). Never set it
 * on a hosted server.
 */
export const TEST_SITE_SERVER_ENV = "IMPORT_TEST_SITE_SERVER";
export const TEST_SITE_URL_HEADER = "x-import-test-url";

/** Outside every blocked range (`isPublicIp`); never connected to. */
const TEST_SITE_IP = "93.184.215.14";
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

type Env = Record<string, string | undefined>;

export function importNetwork(env: Env = process.env): NetworkOptions {
  const server = env[TEST_SITE_SERVER_ENV];
  if (!server || env.VERCEL) return {};
  let base: URL;
  try {
    base = new URL(server);
  } catch {
    return {};
  }
  if (base.protocol !== "http:" || !LOOPBACK.has(base.hostname)) return {};

  const testFetch: typeof globalThis.fetch = async (input, init) => {
    const target = new URL(
      input instanceof Request ? input.url : String(input),
    );
    const headers = new Headers(init?.headers);
    headers.set(TEST_SITE_URL_HEADER, target.href);
    return fetch(new URL(`${target.pathname}${target.search}`, base), {
      ...init,
      headers,
    });
  };
  return {
    fetch: testFetch,
    resolve: async () => [TEST_SITE_IP],
  };
}
