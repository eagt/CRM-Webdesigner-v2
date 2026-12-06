/**
 * Where an export reads the media library from (P9.8b). Stored media are
 * absolute addresses of the `media` bucket of our Supabase project
 * (`prepareUploads`), so the origin is that project's address: `httpMediaFetcher`
 * always allows its origin's own host, which is how a local stack's
 * `127.0.0.1` addresses work, while any other address in a spec still has to
 * pass the guard (no IP addresses, no local names). A library path such as
 * `/media/a.jpg` (fixtures only) is read from the same origin.
 *
 * The end-to-end tests serve bytes from a small server on this machine and set
 * `EXPORT_TEST_MEDIA_ORIGIN` (for example `http://127.0.0.1:3191`) on the test
 * server only. Ignored unless it is plain http on this machine, and always at
 * Vercel (`VERCEL` is set on every Vercel build and function). Never set it on
 * a hosted server.
 */
export const TEST_MEDIA_ORIGIN_ENV = "EXPORT_TEST_MEDIA_ORIGIN";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

type Env = Record<string, string | undefined>;

function origin(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * The end-to-end tests' own server, when it is set and allowed: plain http on
 * this machine, never at Vercel. The media and (P9.10) the fonts are read
 * from it instead of the internet.
 */
export function exportTestOrigin(env: Env = process.env): string | null {
  const test = origin(env[TEST_MEDIA_ORIGIN_ENV]);
  return test &&
    !env.VERCEL &&
    test.protocol === "http:" &&
    LOOPBACK.has(test.hostname)
    ? test.origin
    : null;
}

export function exportMediaOrigin(env: Env = process.env): string | null {
  const test = exportTestOrigin(env);
  if (test) return test;
  const api = origin(env.NEXT_PUBLIC_SUPABASE_URL);
  return api ? api.origin : null;
}
