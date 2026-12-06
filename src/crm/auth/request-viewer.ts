import { createServerClient } from "@supabase/ssr";
import { findMembership } from "./membership";
import { createServiceClient } from "./service-client";
import { supabaseEnv } from "./env";
import type { Viewer } from "../portal/viewer";

/**
 * `resolveViewer` for code that has no `next/headers`: a Pages Router API
 * route (P9.8b) gets the request's cookies as a plain object. Same answer as
 * `resolveViewer` (the person is asked of the Auth server with `getUser`, the
 * organisation and role come from `memberships`), but read only: it never
 * writes the session's cookies (the proxy renews an expiring session when the
 * person opens a page, and these routes are called from such a page).
 */
export async function viewerFromCookies(
  cookies: Partial<Record<string, string>>,
): Promise<Viewer | null> {
  const env = supabaseEnv();
  const db = createServiceClient();
  if (!env || !db) return null;
  const client = createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll: () =>
        Object.entries(cookies).flatMap(([name, value]) =>
          value === undefined ? [] : [{ name, value }],
        ),
      setAll: () => {},
    },
  });
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return null;
  const membership = await findMembership(db, data.user.id).catch(() => null);
  if (!membership) return null;
  return {
    db,
    organisationId: membership.organisationId,
    userId: data.user.id,
    role: membership.role,
  };
}
