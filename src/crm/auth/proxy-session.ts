import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "./env";

/**
 * Refreshes the session on a request and says who it belongs to (P5.1), as
 * https://supabase.com/docs/guides/auth/server-side/nextjs describes. A page
 * cannot write cookies, so the proxy is where an expiring token is renewed:
 * the renewed cookies go on the request (so the page sees them) and on the
 * response (so the browser keeps them). The returned `response` must be the one
 * sent, or the renewed cookies are lost. The person is read with `getUser`,
 * which asks the Auth server, never from the cookie alone.
 */
export async function refreshSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const env = supabaseEnv();
  if (!env) return { response, signedIn: false };
  const client = createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) {
          response.cookies.set(name, value, options);
        }
        // Keep a CDN from caching a response that carries a session.
        for (const [key, value] of Object.entries(headers)) {
          response.headers.set(key, value);
        }
      },
    },
  });
  const { data, error } = await client.auth.getUser();
  return { response, signedIn: !error && data.user !== null };
}
