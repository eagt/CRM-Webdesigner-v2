/**
 * The Supabase address and keys, read when the code runs, never inlined at
 * build time: `process.env` is read as an object (not as
 * `process.env.NEXT_PUBLIC_...`, which Next.js would copy into the build), so
 * the same build serves any stack, as the end-to-end servers need.
 */
type Env = Record<string, string | undefined>;

export interface SupabaseEnv {
  url: string;
  /** The browser-safe key. Enough to sign in and read a session. */
  publishableKey: string;
}

/** The address and publishable key, or `null` when either is missing. */
export function supabaseEnv(env: Env = process.env): SupabaseEnv | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

/** The server-only key that bypasses row-level security, or `null`. Never send it to a browser. */
export function secretKey(env: Env = process.env): string | null {
  return env.SUPABASE_SECRET_KEY || null;
}

/**
 * The Cloudflare Turnstile site key (public by design), or `null` when none is
 * set: then the sign-in form shows no check and sends no token (P5.11). It is
 * read when the code runs and handed to the form as a prop. The secret key is
 * never here: it lives only in the Supabase Auth settings, which verify the token.
 */
export function turnstileSiteKey(env: Env = process.env): string | null {
  return env.TURNSTILE_SITE_KEY || null;
}
