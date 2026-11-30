import { createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { drainOutbox } from "./outbox";
import { senderFromEnv } from "./registry";

type Env = Record<string, string | undefined>;
type Db = SupabaseClient<Database>;

export interface DrainRequestDeps {
  env?: Env;
  /** The server's own client, or `null` when it is not configured. */
  createDb: () => Db | null;
}

/** Compare two strings in constant time, whatever their lengths. */
function sameSecret(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function json(body: Record<string, unknown>, status: number): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/**
 * The timer's way in (P6.5c): `POST` with `Authorization: Bearer <secret>`.
 * - No secret set on the server: every request is refused (never open).
 * - Missing or wrong secret: 401 with an empty body.
 * - Email off or misconfigured: `{ status: "off" }`, nothing is drained.
 * - Otherwise: drains the outbox once and returns only the counts.
 * Nothing returned holds a secret, an address or a provider error.
 */
export async function handleDrainRequest(
  request: Request,
  deps: DrainRequestDeps,
): Promise<Response> {
  const env = deps.env ?? process.env;
  const expected = env.OUTBOX_DRAIN_SECRET ?? "";
  const header = request.headers.get("authorization") ?? "";
  const given = /^Bearer (.+)$/.exec(header)?.[1] ?? "";
  const refused = () =>
    new Response(null, {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  if (expected === "" || given === "") return refused();
  if (!sameSecret(given, expected)) return refused();

  const config = senderFromEnv(env);
  if (!config.ok) return json({ status: "off" }, 200);

  try {
    const db = deps.createDb();
    if (!db) return json({ status: "error" }, 500);
    const { sent, retry, failed } = await drainOutbox(db, config.sender);
    return json({ sent, retry, failed }, 200);
  } catch {
    return json({ status: "error" }, 500);
  }
}
