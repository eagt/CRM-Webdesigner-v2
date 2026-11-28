import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { supabaseEnv } from "./env";

/**
 * A Supabase client that acts as the person who made this request: it reads
 * the session from the request's cookies and, in a server action or route
 * handler, writes the refreshed or cleared cookies back. `null` when Supabase
 * is not configured. Created per request, never shared.
 *
 * Server Components cannot set cookies, so `setAll` ignores that error there:
 * the proxy (`src/proxy.ts`) is what refreshes an expiring session.
 */
export async function createSessionClient() {
  // A session is per request, so say so BEFORE anything else: while Next.js
  // prerenders a page's shell at build time it then stops here. Returning
  // "nobody" first (as a build with no Supabase settings would) bakes a
  // sign-in redirect into the shell for every visitor, signed in or not. It
  // also keeps the client, which reads the clock when it starts, out of the
  // prerender.
  await connection();
  const env = supabaseEnv();
  if (!env) return null;
  const store = await cookies();
  return createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) {
            store.set(name, value, options);
          }
        } catch {
          // A Server Component: the proxy refreshes the session instead.
        }
      },
    },
  });
}

export interface SignedInUser {
  /** An `auth.users` id. */
  id: string;
  email: string | null;
}

/**
 * The signed-in person, or `null`. It asks the Auth server (`getUser`), which
 * checks the token, instead of trusting the cookie (`getSession` does not
 * check it: https://supabase.com/docs/guides/auth/server-side/nextjs). Every
 * server-side decision about who someone is goes through here.
 */
export async function getSignedInUser(): Promise<SignedInUser | null> {
  const client = await createSessionClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null };
}
