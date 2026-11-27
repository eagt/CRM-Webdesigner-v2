import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import type { GenerationActor } from "./actor";

/**
 * The test actor (P3.9): lets the end-to-end test walk the whole path
 * (questionnaire, saved version 1, AI-written version 2, rendered preview)
 * before sign-in exists (P5.1). Delete this file with P5.1, when a real
 * session replaces it (the test then signs in).
 *
 * This is NOT a public, shared or anonymous actor (P3.8, `actor.ts`). It is a
 * fixed identity that exists only where ALL of these hold, checked on every
 * call, and each one alone is enough to switch it off:
 *
 * 1. `ENABLE_E2E_ACTOR` is exactly `true`. Off by default: unset, empty,
 *    `True`, `1` and ` true` are all off. Playwright sets it on its third
 *    server (port 3102) only; `.env.example` has it commented out; it is
 *    never set on Vercel or in CI as a job-wide variable.
 * 2. The server is not on Vercel (`VERCEL` is unset). Vercel sets it at build
 *    and at runtime, so a flag copied there by mistake does nothing.
 * 3. The database is on THIS machine: `NEXT_PUBLIC_SUPABASE_URL` is a loopback
 *    address (`127.0.0.1`, `localhost`, `::1`). The hosted project is never
 *    one, so even a flag that leaked into a real environment cannot write to
 *    the real database or read a real client's site.
 * 4. The server key is set (`SUPABASE_SECRET_KEY`).
 *
 * The organisation, project and author are fixed ids; the browser chooses
 * none of them. The test creates those rows in the local database before it
 * runs and removes them after (`e2e/support/e2e-stack.ts`), so with no such
 * rows a call fails like any unknown project. The AI is not touched here: the
 * test points the organisation's own AI settings at a fake service on this
 * machine (P3.7a), so the real AI code runs and no real AI is called.
 *
 * `tests/crm/e2e-actor.test.ts` holds every switch-off above.
 */

export const E2E_ACTOR_ENV = "ENABLE_E2E_ACTOR";

/** Fixed ids of the rows the test creates (`e2e/support/e2e-stack.ts`). Valid v4 UUIDs. */
export const E2E_ORGANISATION_ID = "00000000-0000-4000-8000-0000000e2e01";
export const E2E_PROJECT_ID = "00000000-0000-4000-8000-0000000e2e02";
export const E2E_AUTHOR_ID = "00000000-0000-4000-8000-0000000e2e03";

type Env = Record<string, string | undefined>;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

function isLoopbackUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      LOOPBACK_HOSTS.has(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

/**
 * The local database address and server key when the test actor is allowed
 * (every condition above holds), otherwise `null`. `env` is a parameter so a
 * test can supply one; `process.env` is read as an object, never as
 * `process.env.NEXT_PUBLIC_...`, which Next.js would copy into the build.
 */
function allowedStack(env: Env): { url: string; secretKey: string } | null {
  if (env[E2E_ACTOR_ENV] !== "true") return null;
  if (env.VERCEL) return null;
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = env.SUPABASE_SECRET_KEY;
  if (!isLoopbackUrl(url) || !secretKey) return null;
  return { url, secretKey };
}

/** Whether the test actor is switched on here. */
export function e2eActorEnabled(env: Env = process.env): boolean {
  return allowedStack(env) !== null;
}

/** The test actor, or `null` unless every condition holds. */
export function e2eActor(env: Env = process.env): GenerationActor | null {
  const stack = allowedStack(env);
  if (!stack) return null;
  return {
    db: createClient<Database>(stack.url, stack.secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
    organisationId: E2E_ORGANISATION_ID,
    projectId: E2E_PROJECT_ID,
    authorId: E2E_AUTHOR_ID,
  };
}
